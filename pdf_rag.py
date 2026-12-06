import io
import os
import re

import psycopg2
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pypdf import PdfReader

# Load GEMINI_API_KEY and DATABASE_URL from .env before initializing clients
load_dotenv()
client = genai.Client()
DATABASE_URL = os.environ["DATABASE_URL"]

EMBEDDING_MODEL = "gemini-embedding-001"
GENERATION_MODEL = "gemini-3.5-flash-lite"


def get_embedding(text: str, task_type: str = "RETRIEVAL_DOCUMENT") -> list[float]:
    # Asymmetric retrieval uses RETRIEVAL_DOCUMENT for stored chunks and RETRIEVAL_QUERY for questions
    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=text,
        config=types.EmbedContentConfig(output_dimensionality=768, task_type=task_type),
    )
    return response.embeddings[0].values


def to_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.8f}" for x in vec) + "]"


def chunk_text(text: str, chunk_size: int = 500, overlap: int = 80) -> list[str]:
    # Overlapping windows split long text into bite-sized chunks without cutting context at boundaries
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []
    step = max(1, chunk_size - overlap)
    return [cleaned[i : i + chunk_size] for i in range(0, len(cleaned), step)]


def ingest_pdf(pdf_bytes: bytes, filename: str) -> dict:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    chunks = chunk_text(full_text)
    rows = [
        (filename, idx, chunk, to_pgvector(get_embedding(chunk, "RETRIEVAL_DOCUMENT")))
        for idx, chunk in enumerate(chunks)
    ]
    # Deleting prior rows for filename in one transaction makes re-uploading idempotent (no duplicates)
    with psycopg2.connect(DATABASE_URL) as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM document_chunks WHERE filename = %s", (filename,))
        cur.executemany(
            "INSERT INTO document_chunks (filename, chunk_index, content, embedding) "
            "VALUES (%s, %s, %s, %s::vector)",
            rows,
        )
    return {"filename": filename, "chunks_stored": len(chunks)}


def ask_pgvector_docs(question: str, top_k: int = 5) -> dict:
    q_vec = to_pgvector(get_embedding(question, "RETRIEVAL_QUERY"))
    keywords = [w for w in re.findall(r"[a-zA-Z0-9]+", question.lower()) if len(w) > 2]
    ts_query = " | ".join(keywords) if keywords else "document"
    # Hybrid Search blends vector semantic similarity with full-text keyword matching (+0.20 boost)
    sql = """
        SELECT filename, chunk_index, content,
               (1 - (embedding <=> %s::vector))
               + CASE WHEN to_tsvector('english', content) @@ to_tsquery('english', %s)
                      THEN 0.20 ELSE 0.0 END AS similarity
        FROM document_chunks
        ORDER BY similarity DESC
        LIMIT %s
    """
    with psycopg2.connect(DATABASE_URL) as conn, conn.cursor() as cur:
        cur.execute(sql, (q_vec, ts_query, top_k))
        matches = cur.fetchall()
    context = "\n\n".join(f"[{fn} #{idx}] {txt}" for fn, idx, txt, _ in matches)
    prompt = (
        "Answer ONLY using the provided context. Recognize natural synonyms "
        "(for example, 'address' may refer to a location/city, email, or website URL if present). "
        "Never invent details. If truly not found in the context, say: "
        "I don't have that information in the uploaded documents.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    response = client.models.generate_content(model=GENERATION_MODEL, contents=prompt)
    return {
        "question": question,
        "matched_sources": [{"filename": fn, "chunk_index": idx} for fn, idx, _, _ in matches],
        "answer": response.text,
    }


if __name__ == "__main__":
    sample_path = "sample.pdf"
    if os.path.exists(sample_path):
        with open(sample_path, "rb") as f:
            print(ingest_pdf(f.read(), sample_path))
        print(ask_pgvector_docs("What is the main topic of this document?"))