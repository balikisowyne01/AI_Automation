import asyncio
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from google import genai
from pydantic import BaseModel, Field

from agent import run_support_agent
from rag import answer_from_docs
from triage import TicketAnalysis, analyze_customer_message

# Load environment variables (such as GEMINI_API_KEY) for streaming calls
load_dotenv()

# Initialize the FastAPI application and allow browser frontends to call it
app = FastAPI(title="AI Support Triage API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# Request and response schemas for all endpoints
class TriageRequest(BaseModel):
    message: str = Field(..., min_length=5)
    customer_email: Optional[str] = None


class TriageResponse(BaseModel):
    customer_email: Optional[str]
    analysis: TicketAnalysis
    auto_escalated: bool


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3)
    top_k: int = Field(default=2, ge=1, le=4)


class AskResponse(BaseModel):
    question: str
    matched_sources: list[str]
    answer: str


class AgentRequest(BaseModel):
    question: str = Field(..., min_length=2)


class AgentResponse(BaseModel):
    question: str
    answer: str


class StreamRequest(BaseModel):
    prompt: str = Field(..., min_length=2)


# Health check for uptime monitoring
@app.get("/health", tags=["System"])
async def health_check() -> dict[str, str]:
    return {"status": "ok"}


# Classify and score incoming tickets off the event loop
@app.post("/api/v1/triage", response_model=TriageResponse, tags=["Triage"])
async def triage_ticket(payload: TriageRequest) -> TriageResponse:
    try:
        analysis = await asyncio.to_thread(analyze_customer_message, payload.message)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    auto_escalated = bool(analysis.requires_escalation) or (
        str(analysis.urgency).lower() == "high"
    )
    return TriageResponse(
        customer_email=payload.customer_email,
        analysis=analysis,
        auto_escalated=auto_escalated,
    )


# Answer policy questions grounded in the RAG knowledge base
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
        answer=result["answer"] or "",
    )


# Run the support agent with tool-calling support
@app.post("/api/v1/agent", response_model=AgentResponse, tags=["Agent"])
async def run_agent(payload: AgentRequest) -> AgentResponse:
    try:
        answer = await asyncio.to_thread(run_support_agent, payload.question)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return AgentResponse(question=payload.question, answer=answer)


# Stream Gemini tokens incrementally over Server-Sent Events (SSE)
@app.post("/api/v1/chat/stream", tags=["Streaming"])
async def stream_chat(payload: StreamRequest) -> StreamingResponse:
    client = genai.Client()

    def token_generator():
        for chunk in client.models.generate_content_stream(
            model="gemini-3.5-flash-lite",
            contents=payload.prompt,
        ):
            if chunk.text:
                yield f"data: {chunk.text}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream")