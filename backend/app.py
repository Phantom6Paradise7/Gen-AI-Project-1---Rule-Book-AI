"""FastAPI application entrypoint for RuleBook AI."""

from __future__ import annotations

import logging
import re
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from chat_service import chat_service
from config import settings
from document_processor import DocumentProcessingError, process_uploaded_document
from gemini_service import GeminiServiceError, gemini_service
from rag_engine import SUPPORTED_MODES, rag_engine
from vector_store import vector_store

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("rulebook_ai.app")

_DOC_ID_RE = re.compile(r"^[a-fA-F0-9]{6,32}$")
_RATE_LIMIT_PATHS = {"/upload", "/chat", "/summarize", "/compare"}
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="AI-powered Rulebook & Policy Assistant using RAG and Google Gemini",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:3000",
        "http://localhost:3000",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    """Apply sliding-window rate limiting on AI/upload routes and add security headers."""
    path = request.url.path
    if request.method == "POST" and path in _RATE_LIMIT_PATHS:
        client_ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        window = settings.RATE_LIMIT_WINDOW_SECONDS
        bucket = _rate_buckets[client_ip]
        while bucket and now - bucket[0] > window:
            bucket.popleft()
        if len(bucket) >= settings.RATE_LIMIT_REQUESTS:
            retry_after = max(1, int(window - (now - bucket[0])))
            return JSONResponse(
                status_code=429,
                content={
                    "detail": (
                        f"Rate limit exceeded ({settings.RATE_LIMIT_REQUESTS} requests per {window}s). "
                        "Please wait before sending another request."
                    )
                },
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


# ---------------------------------------------------------------------------
# Request / Response Models
# ---------------------------------------------------------------------------


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    mode: str = Field(default="ask")
    session_id: str | None = Field(default=None, max_length=64)
    active_doc_ids: list[str] | None = Field(default=None)


class SummarizeRequest(BaseModel):
    doc_id: str | None = Field(default=None, max_length=64)
    chapter_or_topic: str | None = Field(default=None, max_length=500)
    active_doc_ids: list[str] | None = Field(default=None)
    session_id: str | None = Field(default=None, max_length=64)


class CompareRequest(BaseModel):
    rule_a: str = Field(..., min_length=1, max_length=1500)
    rule_b: str = Field(..., min_length=1, max_length=1500)
    doc_id_a: str | None = Field(default=None, max_length=64)
    doc_id_b: str | None = Field(default=None, max_length=64)
    session_id: str | None = Field(default=None, max_length=64)


# ---------------------------------------------------------------------------
# API Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
def health_check() -> dict[str, Any]:
    """Return service health and non-sensitive configuration metadata."""
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "gemini_configured": gemini_service.is_configured(),
        "model": settings.GEMINI_MODEL,
        "embedding_model": settings.GEMINI_EMBEDDING_MODEL,
        "max_file_size_mb": settings.MAX_FILE_SIZE_MB,
        "allowed_extensions": sorted(settings.ALLOWED_EXTENSIONS),
        "modes": SUPPORTED_MODES,
        "knowledge_base": vector_store.stats(),
    }


@app.post("/upload")
async def upload_documents(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """Upload one or more PDF, DOCX, or TXT rulebooks, extract text, and index embeddings."""
    if not files:
        raise HTTPException(status_code=400, detail="No files provided for upload.")

    if len(files) > 10:
        raise HTTPException(status_code=400, detail="Maximum 10 files can be uploaded at once.")

    uploaded_results: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    for upload in files:
        filename = upload.filename or "untitled"
        try:
            raw_bytes = await upload.read()
            processed = process_uploaded_document(filename, raw_bytes)
            texts = [chunk.text for chunk in processed.chunks]
            embeddings = gemini_service.embed_texts(texts, task_type="RETRIEVAL_DOCUMENT")

            doc_meta = processed.to_metadata()
            vector_store.add_document(doc_meta, processed.chunks, embeddings)
            uploaded_results.append(doc_meta)
        except DocumentProcessingError as exc:
            errors.append({"filename": filename, "error": str(exc)})
        except GeminiServiceError as exc:
            # Roll back file on disk if embedding failed
            if "processed" in locals():
                Path(settings.UPLOAD_DIR / processed.stored_filename).unlink(missing_ok=True)
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Unexpected error processing upload '%s'", filename)
            errors.append({"filename": filename, "error": "Unexpected error while processing file."})
        finally:
            await upload.close()

    if not uploaded_results and errors:
        raise HTTPException(status_code=400, detail=errors[0]["error"])

    return {
        "uploaded": uploaded_results,
        "errors": errors,
        "documents": vector_store.list_documents(),
        "knowledge_base": vector_store.stats(),
    }


@app.post("/chat")
def chat_endpoint(payload: ChatRequest) -> dict[str, Any]:
    """Answer a user question grounded strictly in uploaded rulebooks."""
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    mode = payload.mode if payload.mode in SUPPORTED_MODES else "ask"
    session = chat_service.ensure_session(payload.session_id)
    prior_messages = session.get("messages", [])

    try:
        result = rag_engine.answer_question(
            question=question,
            mode=mode,
            active_doc_ids=payload.active_doc_ids,
            history=prior_messages,
        )
    except GeminiServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unhandled error in /chat")
        raise HTTPException(status_code=500, detail="Failed to process chat request.") from exc

    updated_session = chat_service.append_turn(
        session_id=session["session_id"],
        user_message=question,
        assistant_message=result["answer"],
        mode=mode,
        citations=result["citations"],
    )

    return {
        "session_id": updated_session["session_id"],
        "session_title": updated_session["title"],
        "mode": mode,
        "answer": result["answer"],
        "citations": result["citations"],
        "found_in_rulebook": result["found_in_rulebook"],
    }


@app.get("/documents")
def list_documents() -> dict[str, Any]:
    """List all uploaded rulebook documents and vector store statistics."""
    return {
        "documents": vector_store.list_documents(),
        "knowledge_base": vector_store.stats(),
    }


@app.get("/documents/{doc_id}/preview")
def preview_document(doc_id: str) -> dict[str, Any]:
    """Return sanitized extracted preview text and section list for a document."""
    if not _DOC_ID_RE.match(doc_id):
        raise HTTPException(status_code=400, detail="Invalid document ID format.")

    doc = vector_store.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    return {
        "document": doc,
    }


@app.delete("/documents/{doc_id}")
def delete_document(doc_id: str) -> dict[str, Any]:
    """Delete a rulebook document from the vector store and upload storage."""
    if not _DOC_ID_RE.match(doc_id):
        raise HTTPException(status_code=400, detail="Invalid document ID format.")

    removed = vector_store.delete_document(doc_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Document not found.")

    stored_name = removed.get("stored_filename", "")
    if stored_name:
        target_path = (settings.UPLOAD_DIR / stored_name).resolve()
        if settings.UPLOAD_DIR.resolve() in target_path.parents and target_path.is_file():
            target_path.unlink(missing_ok=True)

    return {
        "deleted_id": doc_id,
        "filename": removed.get("filename"),
        "documents": vector_store.list_documents(),
        "knowledge_base": vector_store.stats(),
    }


@app.get("/history")
def get_history(session_id: str | None = Query(default=None)) -> dict[str, Any]:
    """Retrieve all chat sessions, or messages for a specific session_id."""
    if session_id:
        messages = chat_service.get_session_messages(session_id)
        sessions = chat_service.list_sessions()
        match = next((s for s in sessions if s["session_id"] == session_id), None)
        if not match:
            raise HTTPException(status_code=404, detail="Chat session not found.")
        return {
            "session": match,
            "messages": messages,
        }

    sessions = chat_service.list_sessions()
    return {
        "sessions": [
            {
                "session_id": s["session_id"],
                "title": s["title"],
                "created_at": s["created_at"],
                "updated_at": s["updated_at"],
                "message_count": len(s.get("messages", [])),
            }
            for s in sessions
        ]
    }


@app.delete("/history/{session_id}")
def delete_history_session(session_id: str) -> dict[str, Any]:
    """Delete a saved chat session."""
    deleted = chat_service.delete_session(session_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Chat session not found.")
    return {"deleted_session_id": session_id}


@app.post("/summarize")
def summarize_endpoint(payload: SummarizeRequest) -> dict[str, Any]:
    """Generate a structured summary of a rulebook document or specific chapter/topic."""
    if payload.doc_id and not _DOC_ID_RE.match(payload.doc_id):
        raise HTTPException(status_code=400, detail="Invalid document ID format.")

    try:
        result = rag_engine.summarize_document(
            doc_id=payload.doc_id,
            chapter_or_topic=payload.chapter_or_topic,
            active_doc_ids=payload.active_doc_ids,
        )
    except GeminiServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unhandled error in /summarize")
        raise HTTPException(status_code=500, detail="Failed to summarize document.") from exc

    doc_label = "selected rulebooks"
    if payload.doc_id:
        doc = vector_store.get_document(payload.doc_id)
        if doc:
            doc_label = doc["filename"]
    user_prompt = (
        f"Summarize '{payload.chapter_or_topic}' in {doc_label}"
        if payload.chapter_or_topic
        else f"Summarize {doc_label}"
    )

    session = chat_service.ensure_session(payload.session_id)
    updated_session = chat_service.append_turn(
        session_id=session["session_id"],
        user_message=user_prompt,
        assistant_message=result["answer"],
        mode="summarize",
        citations=result["citations"],
    )

    return {
        "session_id": updated_session["session_id"],
        "session_title": updated_session["title"],
        "mode": "summarize",
        "answer": result["answer"],
        "citations": result["citations"],
        "found_in_rulebook": result["found_in_rulebook"],
    }


@app.post("/compare")
def compare_endpoint(payload: CompareRequest) -> dict[str, Any]:
    """Compare two rules, clauses, or policy topics from uploaded rulebooks."""
    for did in (payload.doc_id_a, payload.doc_id_b):
        if did and not _DOC_ID_RE.match(did):
            raise HTTPException(status_code=400, detail="Invalid document ID format.")

    try:
        result = rag_engine.compare_rules(
            rule_a=payload.rule_a.strip(),
            rule_b=payload.rule_b.strip(),
            doc_id_a=payload.doc_id_a,
            doc_id_b=payload.doc_id_b,
        )
    except GeminiServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unhandled error in /compare")
        raise HTTPException(status_code=500, detail="Failed to compare rules.") from exc

    user_prompt = f"Compare Rule A: '{payload.rule_a.strip()}' vs Rule B: '{payload.rule_b.strip()}'"
    session = chat_service.ensure_session(payload.session_id)
    updated_session = chat_service.append_turn(
        session_id=session["session_id"],
        user_message=user_prompt,
        assistant_message=result["answer"],
        mode="compare",
        citations=result["citations"],
    )

    return {
        "session_id": updated_session["session_id"],
        "session_title": updated_session["title"],
        "mode": "compare",
        "answer": result["answer"],
        "citations": result["citations"],
        "found_in_rulebook": result["found_in_rulebook"],
    }


# ---------------------------------------------------------------------------
# Frontend Static Serving
# ---------------------------------------------------------------------------

if settings.FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(settings.FRONTEND_DIR)), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    index_path = settings.FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend index.html not found.")
    return FileResponse(str(index_path))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app:app",
        host=settings.HOST,
        port=settings.PORT,
        reload=False,
    )
