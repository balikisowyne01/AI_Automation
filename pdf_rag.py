import io
import os
import re

import psycopg2
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pypdf import PdfReader

load_dotenv()

EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001")
GENERATION_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")


def is_pgvector_configured() -> bool:
    return bool(os.getenv("DATABASE_URL"))


def _get_database_url() -> str:
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError(
            "DATABASE_URL is not configured. Set PostgreSQL + pgvector DATABASE_URL in .env to use PDF RAG."
        )
    return url


def _get_client() -> genai.Client:
    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Add it to your .env file to use PDF RAG."
        )
    return genai.Client()


def get_embedding(text: str, task_type: str = "RETRIEVAL_DOCUMENT") -> list[float]:
    client = _get_client()
    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=text,
        config=types.EmbedContentConfig(output_dimensionality=768, task_type=task_type),
    )
    return list(response.embeddings[0].values)


def to_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.8f}" for x in vec) + "]"


def chunk_text(text: str, chunk_size: int = 500, overlap: int = 80) -> list[str]:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []
    step = max(1, chunk_size - overlap)
    return [cleaned[i : i + chunk_size] for i in range(0, len(cleaned), step)]


def ingest_pdf(pdf_bytes: bytes, filename: str) -> dict:
    database_url = _get_database_url()
    reader = PdfReader(io.BytesIO(pdf_bytes))
    full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    chunks = chunk_text(full_text)
    if not chunks:
        raise ValueError("No extractable text was found in the uploaded PDF.")

    rows = [
        (filename, idx, chunk, to_pgvector(get_embedding(chunk, "RETRIEVAL_DOCUMENT")))
        for idx, chunk in enumerate(chunks)
    ]
    with psycopg2.connect(database_url) as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM document_chunks WHERE filename = %s", (filename,))
        cur.executemany(
            "INSERT INTO document_chunks (filename, chunk_index, content, embedding) "
            "VALUES (%s, %s, %s, %s::vector)",
            rows,
        )
    return {"filename": filename, "chunks_stored": len(chunks), "pages": len(reader.pages)}


def list_documents() -> list[dict]:
    database_url = _get_database_url()
    with psycopg2.connect(database_url) as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT filename, COUNT(*) AS chunk_count "
            "FROM document_chunks GROUP BY filename ORDER BY filename ASC"
        )
        rows = cur.fetchall()
    return [{"filename": fn, "chunk_count": int(cnt)} for fn, cnt in rows]


def delete_document(filename: str) -> dict:
    database_url = _get_database_url()
    with psycopg2.connect(database_url) as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM document_chunks WHERE filename = %s", (filename,))
        deleted = cur.rowcount
    return {"filename": filename, "chunks_deleted": int(deleted)}


def ask_pgvector_docs(question: str, top_k: int = 5) -> dict:
    database_url = _get_database_url()
    q_vec = to_pgvector(get_embedding(question, "RETRIEVAL_QUERY"))
    keywords = [w for w in re.findall(r"[a-zA-Z0-9]+", question.lower()) if len(w) > 2]
    ts_query = " | ".join(keywords) if keywords else "document"
    sql = """
        SELECT filename, chunk_index, content,
               (1 - (embedding <=> %s::vector))
               + CASE WHEN to_tsvector('english', content) @@ to_tsquery('english', %s)
                      THEN 0.20 ELSE 0.0 END AS similarity
        FROM document_chunks
        ORDER BY similarity DESC
        LIMIT %s
    """
    with psycopg2.connect(database_url) as conn, conn.cursor() as cur:
        cur.execute(sql, (q_vec, ts_query, top_k))
        matches = cur.fetchall()

    if not matches:
        return {
            "question": question,
            "matched_sources": [],
            "answer": "No uploaded PDF documents were found in the vector database.",
        }

    context = "\n\n".join(f"[{fn} #{idx}] {txt}" for fn, idx, txt, _ in matches)
    prompt = (
        "Answer ONLY using the provided context. Recognize natural synonyms "
        "(for example, 'address' may refer to a location/city, email, or website URL if present). "
        "Never invent details. If truly not found in the context, say: "
        "I don't have that information in the uploaded documents.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    client = _get_client()
    response = client.models.generate_content(model=GENERATION_MODEL, contents=prompt)
    return {
        "question": question,
        "matched_sources": [
            {
                "filename": fn,
                "chunk_index": idx,
                "similarity": round(float(sim), 4),
            }
            for fn, idx, _, sim in matches
        ],
        "answer": response.text or "",
    }


if __name__ == "__main__":
    sample_path = "sample.pdf"
    if os.path.exists(sample_path):
        with open(sample_path, "rb") as f:
            print(ingest_pdf(f.read(), sample_path))
        print(ask_pgvector_docs("What is the main topic of this document?"))
