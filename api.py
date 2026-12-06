import asyncio
import json
import os
import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from agent import (
    ESCALATION_TICKETS,
    get_available_tools,
    run_support_agent_detailed,
)
from pdf_rag import (
    ask_pgvector_docs,
    delete_document,
    ingest_pdf,
    is_pgvector_configured,
    list_documents,
)
from rag import (
    EMBEDDING_MODEL,
    GENERATION_MODEL,
    KNOWLEDGE_BASE,
    add_knowledge_entry,
    answer_from_docs,
    delete_knowledge_entry,
    list_knowledge_base,
)
from triage import TicketAnalysis, analyze_customer_message

load_dotenv()

app = FastAPI(
    title="AI Support & Automation Workbench API",
    version="2.0.0",
    description=(
        "Full-stack AI support automation backend featuring structured ticket triage, "
        "batch triage & analytics, Policy RAG, Hybrid pgvector PDF RAG, tool-calling "
        "support agent, and SSE token streaming."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "*",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Live in-memory session store for triaged tickets (starts empty on server boot)
TRIAGE_HISTORY: list[dict] = []


# ===================== Schemas =====================
class TriageRequest(BaseModel):
    message: str = Field(..., min_length=5)
    customer_email: Optional[str] = None


class TriageResponse(BaseModel):
    id: str
    created_at: str
    customer_email: Optional[str]
    message: str
    analysis: TicketAnalysis
    auto_escalated: bool


class BatchTriageRequest(BaseModel):
    tickets: list[TriageRequest] = Field(..., min_length=1, max_length=25)


class BatchTriageResponse(BaseModel):
    total: int
    escalated_count: int
    by_category: dict[str, int]
    by_urgency: dict[str, int]
    results: list[TriageResponse]


class SourceScore(BaseModel):
    content: str
    score: float


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3)
    top_k: int = Field(default=2, ge=1, le=6)


class AskResponse(BaseModel):
    question: str
    matched_sources: list[str]
    source_scores: list[SourceScore] = Field(default_factory=list)
    answer: str


class KnowledgeEntryRequest(BaseModel):
    content: str = Field(..., min_length=5, max_length=2000)


class AgentRequest(BaseModel):
    question: str = Field(..., min_length=2)


class AgentResponse(BaseModel):
    question: str
    answer: str
    tools_used: list[str] = Field(default_factory=list)


class PdfAskRequest(BaseModel):
    question: str = Field(..., min_length=3)
    top_k: int = Field(default=5, ge=1, le=10)


class StreamRequest(BaseModel):
    prompt: str = Field(..., min_length=2)
    system_instruction: Optional[str] = None
    temperature: float = Field(default=0.4, ge=0.0, le=1.5)


def _record_triage(payload: TriageRequest, analysis: TicketAnalysis) -> TriageResponse:
    auto_escalated = bool(analysis.requires_escalation) or (
        str(analysis.urgency).lower() == "high"
    )
    record = TriageResponse(
        id=f"TRG-{uuid.uuid4().hex[:6].upper()}",
        created_at=datetime.now(timezone.utc).isoformat(),
        customer_email=payload.customer_email,
        message=payload.message,
        analysis=analysis,
        auto_escalated=auto_escalated,
    )
    TRIAGE_HISTORY.insert(0, record.model_dump())
    if len(TRIAGE_HISTORY) > 200:
        del TRIAGE_HISTORY[200:]
    return record


# ===================== System & Health =====================
@app.get("/health", tags=["System"])
async def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/v1/status", tags=["System"])
async def system_status() -> dict:
    return {
        "status": "ok",
        "version": app.version,
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY")),
        "pgvector_configured": is_pgvector_configured(),
        "model": GENERATION_MODEL,
        "embedding_model": EMBEDDING_MODEL,
        "knowledge_base_count": len(KNOWLEDGE_BASE),
        "available_tools": get_available_tools(),
        "session_triage_count": len(TRIAGE_HISTORY),
        "session_escalation_count": len(ESCALATION_TICKETS),
    }


# ===================== Triage & Analytics =====================
@app.post("/api/v1/triage", response_model=TriageResponse, tags=["Triage"])
async def triage_ticket(payload: TriageRequest) -> TriageResponse:
    try:
        analysis = await asyncio.to_thread(analyze_customer_message, payload.message)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return _record_triage(payload, analysis)


@app.post("/api/v1/triage/batch", response_model=BatchTriageResponse, tags=["Triage"])
async def triage_tickets_batch(payload: BatchTriageRequest) -> BatchTriageResponse:
    async def _run_one(item: TriageRequest) -> TriageResponse:
        analysis = await asyncio.to_thread(analyze_customer_message, item.message)
        return _record_triage(item, analysis)

    try:
        results = await asyncio.gather(*(_run_one(t) for t in payload.tickets))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    by_category = Counter(r.analysis.category for r in results)
    by_urgency = Counter(r.analysis.urgency for r in results)
    escalated_count = sum(1 for r in results if r.auto_escalated)

    return BatchTriageResponse(
        total=len(results),
        escalated_count=escalated_count,
        by_category=dict(by_category),
        by_urgency=dict(by_urgency),
        results=list(results),
    )


@app.get("/api/v1/triage/history", tags=["Triage"])
async def get_triage_history(limit: int = 50) -> dict:
    capped = max(1, min(limit, 200))
    return {"total": len(TRIAGE_HISTORY), "items": TRIAGE_HISTORY[:capped]}


@app.delete("/api/v1/triage/history", tags=["Triage"])
async def clear_triage_history() -> dict:
    cleared = len(TRIAGE_HISTORY)
    TRIAGE_HISTORY.clear()
    return {"cleared": cleared}


@app.get("/api/v1/analytics", tags=["Analytics"])
async def get_analytics() -> dict:
    total = len(TRIAGE_HISTORY)
    escalated = sum(1 for item in TRIAGE_HISTORY if item["auto_escalated"])
    by_category = Counter(item["analysis"]["category"] for item in TRIAGE_HISTORY)
    by_urgency = Counter(item["analysis"]["urgency"] for item in TRIAGE_HISTORY)
    by_sentiment = Counter(
        item["analysis"].get("sentiment", "neutral") for item in TRIAGE_HISTORY
    )
    avg_confidence = (
        round(
            sum(float(item["analysis"].get("confidence", 0.0)) for item in TRIAGE_HISTORY)
            / total,
            3,
        )
        if total
        else 0.0
    )
    return {
        "total_triaged": total,
        "escalated_count": escalated,
        "escalation_rate": round((escalated / total) * 100, 1) if total else 0.0,
        "avg_confidence": avg_confidence,
        "by_category": dict(by_category),
        "by_urgency": dict(by_urgency),
        "by_sentiment": dict(by_sentiment),
        "agent_escalations": ESCALATION_TICKETS[-20:],
        "recent_tickets": TRIAGE_HISTORY[:10],
    }


# ===================== Policy RAG & Knowledge Base =====================
@app.post("/api/v1/ask", response_model=AskResponse, tags=["RAG"])
async def ask_docs(payload: AskRequest) -> AskResponse:
    try:
        result = await asyncio.to_thread(
            answer_from_docs, payload.question, payload.top_k
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return AskResponse(
        question=result["question"],
        matched_sources=result["matched_sources"],
        source_scores=result.get("source_scores", []),
        answer=result["answer"] or "",
    )


@app.get("/api/v1/knowledge-base", tags=["RAG"])
async def get_knowledge_base() -> dict:
    items = list_knowledge_base()
    return {"total": len(items), "items": items}


@app.post("/api/v1/knowledge-base", tags=["RAG"])
async def create_knowledge_entry(payload: KnowledgeEntryRequest) -> dict:
    try:
        return add_knowledge_entry(payload.content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/v1/knowledge-base/{index}", tags=["RAG"])
async def remove_knowledge_entry(index: int) -> dict:
    try:
        return delete_knowledge_entry(index)
    except IndexError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# ===================== Support Agent =====================
@app.get("/api/v1/agent/tools", tags=["Agent"])
async def list_agent_tools() -> dict:
    return {"tools": get_available_tools()}


@app.post("/api/v1/agent", response_model=AgentResponse, tags=["Agent"])
async def run_agent(payload: AgentRequest) -> AgentResponse:
    try:
        result = await asyncio.to_thread(run_support_agent_detailed, payload.question)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return AgentResponse(
        question=payload.question,
        answer=result["answer"],
        tools_used=result.get("tools_used", []),
    )


# ===================== PDF Hybrid RAG (pgvector) =====================
@app.get("/api/v1/documents", tags=["PDF RAG"])
async def get_uploaded_documents() -> dict:
    if not is_pgvector_configured():
        return {"configured": False, "documents": []}
    try:
        docs = await asyncio.to_thread(list_documents)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"configured": True, "documents": docs}


@app.post("/api/v1/documents/upload", tags=["PDF RAG"])
async def upload_pdf_document(file: UploadFile = File(...)) -> dict:
    filename = file.filename or "document.pdf"
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")
    pdf_bytes = await file.read()
    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Uploaded PDF file is empty.")
    try:
        return await asyncio.to_thread(ingest_pdf, pdf_bytes, filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/v1/documents/ask", tags=["PDF RAG"])
async def ask_pdf_documents(payload: PdfAskRequest) -> dict:
    try:
        return await asyncio.to_thread(
            ask_pgvector_docs, payload.question, payload.top_k
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.delete("/api/v1/documents/{filename}", tags=["PDF RAG"])
async def remove_pdf_document(filename: str) -> dict:
    try:
        return await asyncio.to_thread(delete_document, filename)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


# ===================== Streaming Chat (SSE) =====================
@app.post("/api/v1/chat/stream", tags=["Streaming"])
async def stream_chat(payload: StreamRequest) -> StreamingResponse:
    if not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(
            status_code=503,
            detail="GEMINI_API_KEY is not configured. Add it to your .env file to enable streaming chat.",
        )

    client = genai.Client()
    config = types.GenerateContentConfig(
        temperature=payload.temperature,
        system_instruction=payload.system_instruction or None,
    )

    def token_generator():
        try:
            for chunk in client.models.generate_content_stream(
                model=GENERATION_MODEL,
                contents=payload.prompt,
                config=config,
            ):
                if chunk.text:
                    yield f"data: {json.dumps({'token': chunk.text})}\n\n"
            yield "data: [DONE]\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream")


# ===================== Optional Built Frontend Hosting =====================
FRONTEND_DIST = Path(__file__).parent / "frontend" / "dist"
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/", include_in_schema=False)
    async def serve_frontend() -> FileResponse:
        return FileResponse(FRONTEND_DIST / "index.html")
