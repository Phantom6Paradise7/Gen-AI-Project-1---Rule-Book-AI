"""Document ingestion, validation, text extraction, cleaning, and chunking."""

from __future__ import annotations

import re
import uuid
import zipfile
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from pypdf import PdfReader

from config import settings


class DocumentProcessingError(Exception):
    """Raised when an uploaded file fails validation or text extraction."""


@dataclass
class TextChunk:
    """A single indexed chunk of a rulebook document."""

    chunk_id: str
    doc_id: str
    document_name: str
    page_number: int | None
    section: str
    chunk_index: int
    text: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ProcessedDocument:
    """Result of validating, extracting, and chunking an uploaded document."""

    doc_id: str
    filename: str
    stored_filename: str
    file_type: str
    file_size: int
    uploaded_at: str
    page_count: int
    chunk_count: int
    char_count: int
    preview_text: str
    sections: list[str]
    chunks: list[TextChunk]

    def to_metadata(self) -> dict[str, Any]:
        return {
            "id": self.doc_id,
            "filename": self.filename,
            "stored_filename": self.stored_filename,
            "file_type": self.file_type,
            "file_size": self.file_size,
            "uploaded_at": self.uploaded_at,
            "page_count": self.page_count,
            "chunk_count": self.chunk_count,
            "char_count": self.char_count,
            "preview_text": self.preview_text,
            "sections": self.sections,
        }


_HEADING_PATTERNS = [
    re.compile(
        r"^(?:chapter|section|article|part|rule|clause|regulation|schedule|appendix)\s+"
        r"[0-9ivxlcdm]+(?:\.[0-9a-z]+)*(?:\s*[:.\-–—]\s*.*)?$",
        re.IGNORECASE,
    ),
    re.compile(r"^#{1,4}\s+(.+)$"),
    re.compile(r"^\d+(?:\.\d+){0,3}[.)]?\s+[A-Z][A-Za-z0-9 ,\-/&()]{2,80}$"),
]


def sanitize_filename(original_name: str) -> str:
    """Return a safe display filename without directory traversal components."""
    name = Path(original_name or "document").name
    cleaned = re.sub(r"[^A-Za-z0-9._\- ]+", "_", name).strip(" .")
    return cleaned or "document.txt"


def validate_file_bytes(filename: str, raw_bytes: bytes) -> str:
    """Validate extension, file size, and basic file signature/magic bytes."""
    if not raw_bytes:
        raise DocumentProcessingError("Uploaded file is empty.")

    if len(raw_bytes) > settings.MAX_FILE_SIZE_BYTES:
        raise DocumentProcessingError(
            f"File exceeds maximum allowed size of {settings.MAX_FILE_SIZE_MB} MB."
        )

    ext = Path(filename).suffix.lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(settings.ALLOWED_EXTENSIONS))
        raise DocumentProcessingError(f"Unsupported file format '{ext}'. Allowed formats: {allowed}.")

    if ext == ".pdf":
        if not raw_bytes.lstrip().startswith(b"%PDF-"):
            raise DocumentProcessingError("Invalid PDF file: missing %PDF- header.")
    elif ext == ".docx":
        if not raw_bytes.startswith(b"PK"):
            raise DocumentProcessingError("Invalid DOCX file: expected a valid Office Open XML archive.")
    elif ext == ".txt":
        if b"\x00" in raw_bytes[:4096]:
            raise DocumentProcessingError("Invalid TXT file: binary content detected.")

    return ext


def clean_text(text: str) -> str:
    """Normalize whitespace and strip control characters while preserving paragraph breaks."""
    if not text:
        return ""
    text = text.replace("\x00", "")
    # Rejoin hyphenated words broken across PDF lines
    text = re.sub(r"(\w)-\s*\n\s*(\w)", r"\1\2", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    # Remove non-printable control chars except newline and tab
    text = re.sub(r"[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)
    # Collapse excessive spaces on each line
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    cleaned = "\n".join(lines)
    # Collapse 3+ newlines into 2 newlines
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _detect_heading(line: str) -> str | None:
    """Detect whether a single line looks like a chapter/section heading."""
    candidate = line.strip()
    if not candidate or len(candidate) > 110:
        return None
    for idx, pattern in enumerate(_HEADING_PATTERNS):
        match = pattern.match(candidate)
        if match:
            if idx == 1:
                return match.group(1).strip()
            return candidate
    # Short ALL-CAPS heading heuristic (at least 2 words or >= 4 alpha chars)
    letters = [c for c in candidate if c.isalpha()]
    if 4 <= len(letters) <= 70 and candidate == candidate.upper() and not candidate.endswith("."):
        return candidate.title()
    return None


def _extract_pdf_pages(file_path: Path) -> list[tuple[int, str, str | None]]:
    """Extract (page_number, text, initial_section) from each PDF page."""
    try:
        reader = PdfReader(str(file_path))
    except Exception as exc:
        raise DocumentProcessingError(f"Failed to read PDF document: {exc}") from exc

    if reader.is_encrypted:
        try:
            if reader.decrypt("") == 0:
                raise DocumentProcessingError("Encrypted PDFs requiring a password are not supported.")
        except Exception as exc:
            raise DocumentProcessingError("Encrypted PDFs requiring a password are not supported.") from exc

    pages: list[tuple[int, str, str | None]] = []
    for idx, page in enumerate(reader.pages, start=1):
        try:
            raw = page.extract_text() or ""
        except Exception:
            raw = ""
        cleaned = clean_text(raw)
        if cleaned:
            pages.append((idx, cleaned, None))
    return pages


def _extract_docx_segments(file_path: Path) -> list[tuple[int | None, str, str | None]]:
    """Extract text segments from a DOCX file, preserving heading hierarchy and tables."""
    try:
        doc = DocxDocument(str(file_path))
    except zipfile.BadZipFile as exc:
        raise DocumentProcessingError("Invalid or corrupted DOCX archive.") from exc
    except Exception as exc:
        raise DocumentProcessingError(f"Failed to read DOCX document: {exc}") from exc

    segments: list[tuple[int | None, str, str | None]] = []
    current_section = "General"
    buffer: list[str] = []

    def flush_buffer(section_name: str) -> None:
        if buffer:
            joined = clean_text("\n\n".join(buffer))
            if joined:
                segments.append((None, joined, section_name))
            buffer.clear()

    for para in doc.paragraphs:
        text = clean_text(para.text)
        if not text:
            continue
        style_name = (para.style.name if para.style else "") or ""
        if "heading" in style_name.lower() or _detect_heading(text):
            flush_buffer(current_section)
            current_section = _detect_heading(text) or text[:100]
            buffer.append(text)
        else:
            buffer.append(text)

    for table in doc.tables:
        rows_text: list[str] = []
        for row in table.rows:
            cells = [clean_text(cell.text).replace("\n", " ") for cell in row.cells]
            if any(cells):
                rows_text.append(" | ".join(cells))
        if rows_text:
            buffer.append("\n".join(rows_text))

    flush_buffer(current_section)
    return segments


def _extract_txt_segments(raw_bytes: bytes) -> list[tuple[int | None, str, str | None]]:
    """Decode and clean TXT bytes."""
    decoded = None
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            decoded = raw_bytes.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if decoded is None:
        raise DocumentProcessingError("Unable to decode text file with UTF-8 or Latin-1.")

    cleaned = clean_text(decoded)
    if not cleaned:
        return []
    return [(None, cleaned, None)]


def _split_into_chunks(
    text: str,
    chunk_size: int,
    overlap: int,
) -> list[str]:
    """Split text into overlapping chunks along paragraph/sentence boundaries."""
    if len(text) <= chunk_size:
        return [text]

    chunks: list[str] = []
    start = 0
    length = len(text)

    while start < length:
        end = min(start + chunk_size, length)
        if end < length:
            # Prefer breaking on paragraph, then newline, then sentence end, then space
            window_start = start + int(chunk_size * 0.55)
            split_pos = -1
            for sep in ("\n\n", "\n", ". ", "; ", " "):
                pos = text.rfind(sep, window_start, end)
                if pos != -1:
                    split_pos = pos + len(sep)
                    break
            if split_pos > start:
                end = split_pos

        piece = text[start:end].strip()
        if piece:
            chunks.append(piece)

        if end >= length:
            break
        next_start = max(end - overlap, start + 1)
        start = next_start

    return chunks


def _segment_by_sections(
    segments: list[tuple[int | None, str, str | None]],
) -> list[tuple[int | None, str, str]]:
    """Break page/file segments into (page_number, section_title, text_block) tuples."""
    blocks: list[tuple[int | None, str, str]] = []
    active_section = "General"

    for page_num, text, explicit_section in segments:
        if explicit_section:
            active_section = explicit_section
        lines = text.split("\n")
        current_lines: list[str] = []

        for line in lines:
            heading = _detect_heading(line)
            if heading:
                if current_lines:
                    block_text = "\n".join(current_lines).strip()
                    if block_text:
                        blocks.append((page_num, active_section, block_text))
                    current_lines = []
                active_section = heading
                current_lines.append(line)
            else:
                current_lines.append(line)

        if current_lines:
            block_text = "\n".join(current_lines).strip()
            if block_text:
                blocks.append((page_num, active_section, block_text))

    return blocks


def process_uploaded_document(original_filename: str, raw_bytes: bytes) -> ProcessedDocument:
    """Validate, persist safely, extract text, and chunk an uploaded rulebook."""
    safe_display_name = sanitize_filename(original_filename)
    ext = validate_file_bytes(safe_display_name, raw_bytes)

    doc_id = uuid.uuid4().hex[:12]
    stored_filename = f"{doc_id}_{safe_display_name}"
    stored_path = (settings.UPLOAD_DIR / stored_filename).resolve()

    # Prevent path traversal outside UPLOAD_DIR
    if settings.UPLOAD_DIR.resolve() not in stored_path.parents:
        raise DocumentProcessingError("Invalid storage path resolved.")

    stored_path.write_bytes(raw_bytes)

    try:
        if ext == ".pdf":
            raw_segments = _extract_pdf_pages(stored_path)
            page_count = len(PdfReader(str(stored_path)).pages)
        elif ext == ".docx":
            raw_segments = _extract_docx_segments(stored_path)
            page_count = max(1, (sum(len(s[1]) for s in raw_segments) // 2500) + 1)
        else:
            raw_segments = _extract_txt_segments(raw_bytes)
            page_count = max(1, (sum(len(s[1]) for s in raw_segments) // 2500) + 1)
    except Exception:
        # Clean up stored file if extraction failed
        stored_path.unlink(missing_ok=True)
        raise

    if not raw_segments:
        stored_path.unlink(missing_ok=True)
        raise DocumentProcessingError(
            f"No readable text could be extracted from '{safe_display_name}'. "
            "Scanned image-only PDFs without embedded text are not supported."
        )

    section_blocks = _segment_by_sections(raw_segments)
    chunks: list[TextChunk] = []
    seen_sections: list[str] = []

    chunk_idx = 0
    for page_num, section_title, block_text in section_blocks:
        if section_title and section_title not in seen_sections:
            seen_sections.append(section_title)
        for piece in _split_into_chunks(block_text, settings.CHUNK_SIZE, settings.CHUNK_OVERLAP):
            chunks.append(
                TextChunk(
                    chunk_id=f"{doc_id}_c{chunk_idx}",
                    doc_id=doc_id,
                    document_name=safe_display_name,
                    page_number=page_num,
                    section=section_title or "General",
                    chunk_index=chunk_idx,
                    text=piece,
                )
            )
            chunk_idx += 1

    if not chunks:
        stored_path.unlink(missing_ok=True)
        raise DocumentProcessingError("Document contained no indexable text chunks.")

    full_text = "\n\n".join(seg[1] for seg in raw_segments)
    preview_text = full_text[:2000] + ("..." if len(full_text) > 2000 else "")

    return ProcessedDocument(
        doc_id=doc_id,
        filename=safe_display_name,
        stored_filename=stored_filename,
        file_type=ext.lstrip(".").upper(),
        file_size=len(raw_bytes),
        uploaded_at=datetime.now(timezone.utc).isoformat(),
        page_count=page_count,
        chunk_count=len(chunks),
        char_count=len(full_text),
        preview_text=preview_text,
        sections=seen_sections[:40],
        chunks=chunks,
    )
