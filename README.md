# RuleBook AI

**RuleBook AI** is an AI-powered, Retrieval-Augmented Generation (RAG) chatbot built with **FastAPI**, **FAISS**, **Google Gemini (`google-genai` SDK)**, and **Bootstrap 5**. It allows users to upload rulebooks, policies, regulations, manuals, and guidelines in **PDF**, **DOCX**, and **TXT** formats and ask questions strictly grounded in the uploaded documents—with source citations, page numbers, section headings, and context relevance scores.

---

## Key Features

- **Multi-Format Document Ingestion**: Drag-and-drop or browse multiple `.pdf`, `.docx`, and `.txt` files with file size and magic-byte validation, text cleaning, section/heading detection, and overlapping chunking.
- **Semantic RAG Pipeline**: Generates normalized vector embeddings using Google Gemini (`gemini-embedding-001`) and indexes them in a persistent local **FAISS** vector database (`IndexFlatIP`).
- **6 Specialized Rulebook Modes**:
  - **Ask Rulebook** — Direct, strictly grounded answers with citations.
  - **Explain Simply** — Beginner-friendly explanations of complex legal or policy text.
  - **Rule Summarizer** — Chapter, section, or full-document summaries.
  - **Rule Comparison** — Side-by-side comparison of two rules, clauses, or documents.
  - **Scenario Analysis** — Evaluates hypothetical situations against uploaded rules, exceptions, and penalties.
  - **Important Rules** — Extracts mandatory rules, restrictions, exceptions, deadlines, and penalties.
- **Anti-Hallucination & Prompt-Injection Defense**: Explicitly responds `"I couldn't find this information in the uploaded rulebook."` when answers are absent from the retrieved context, and treats uploaded document content strictly as untrusted reference material.
- **Modern Dark Navy Glassmorphism UI**: Responsive 3-column dashboard with chat history, document preview, active-document filtering, and clickable inline citation badges.

---

## Project Structure

```text
rulebook-ai/
├── backend/
│   ├── app.py                  # FastAPI application, endpoints, rate limiting, security headers
│   ├── config.py               # Environment configuration via python-dotenv
│   ├── gemini_service.py       # Official google-genai SDK wrapper (generation + embeddings)
│   ├── document_processor.py   # PDF, DOCX, TXT validation, extraction, cleaning, chunking
│   ├── vector_store.py         # Persistent FAISS index and document metadata store
│   ├── rag_engine.py           # RAG retrieval, prompt-injection defense, and 6 chatbot modes
│   ├── chat_service.py         # Persistent multi-session chat history
│   └── requirements.txt        # Python dependencies
├── frontend/
│   ├── index.html              # Responsive Bootstrap 5 UI
│   ├── style.css               # Dark navy + blue/violet glassmorphism theme
│   └── script.js               # Interactive frontend controller
├── uploads/                    # Uploaded rulebook files (gitignored)
├── vector_db/                  # Persisted FAISS index, chunks, and chat history (gitignored)
├── .env                        # Local environment variables (gitignored)
├── .env.example                # Template environment configuration
├── .gitignore
└── README.md
```

---

## Installation & Setup

### 1. Prerequisites
- Python **3.11+** (tested on Python 3.14)
- A Google Gemini API key from Google AI Studio

### 2. Create a Virtual Environment & Install Dependencies
```bash
cd rulebook-ai
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
```

### 3. Configure Environment Variables (API Key)
Copy `.env.example` to `.env` if needed, and set your Gemini API key:
```bash
cp .env.example .env
```

Edit `.env`:
```env
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-4-hydrogen        # Or gemini-3.5-flash-lite for higher free-tier quota
GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSION=768
GEMINI_TIMEOUT_MS=45000
HOST=127.0.0.1
PORT=8000
MAX_FILE_SIZE_MB=15
```

> **Security Note:** Never commit `.env` to GitHub or expose `GEMINI_API_KEY` in frontend JavaScript. All Gemini API calls run exclusively on the Python backend.

---

## Running Locally

Start the FastAPI server from the `backend/` directory:

```bash
cd backend
../.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000
```

Then open your browser at:
- **App UI**: `http://127.0.0.1:8000`
- **Interactive API Docs (Swagger)**: `http://127.0.0.1:8000/docs`

---

## Backend API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Health check and non-sensitive model/KB status |
| `POST` | `/upload` | Upload & index one or more PDF, DOCX, or TXT rulebooks |
| `POST` | `/chat` | Submit a question (`ask`, `explain`, `summarize`, `compare`, `scenario`, `important`) |
| `GET` | `/documents` | List uploaded documents and knowledge base stats |
| `GET` | `/documents/{id}/preview` | Retrieve extracted preview text and detected sections |
| `DELETE` | `/documents/{id}` | Delete a document from storage and rebuild the FAISS index |
| `GET` | `/history` | List chat sessions or fetch a specific session (`?session_id=...`) |
| `DELETE` | `/history/{session_id}` | Delete a chat session |
| `POST` | `/summarize` | Summarize a selected document or specific chapter/topic |
| `POST` | `/compare` | Compare two rules or topics across uploaded documents |

---

## Production Deployment

1. Set environment variables securely in your hosting platform (Cloud Run, Render, Railway, Fly.io, or a VPS with systemd + Nginx):
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL`
   - `GEMINI_EMBEDDING_MODEL`
   - `HOST=0.0.0.0`
   - `PORT=8000`
2. Persist `uploads/` and `vector_db/` on a mounted persistent volume so uploaded documents, FAISS indices, and chat history survive container restarts.
3. Run behind a reverse proxy (HTTPS via Nginx, Caddy, or Cloud Load Balancer) using Uvicorn/Gunicorn workers:
   ```bash
   uvicorn app:app --host 0.0.0.0 --port 8000 --workers 2
   ```
   *(Note: if scaling beyond 1 worker process, migrate `vector_store.py` and `chat_service.py` persistence to a shared vector DB / SQLite or PostgreSQL store.)*
