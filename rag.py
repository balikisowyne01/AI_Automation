import math
import os

from dotenv import load_dotenv
from google import genai

load_dotenv()

EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001")
GENERATION_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

KNOWLEDGE_BASE: list[str] = [
    "Refund requests are accepted within 7 days of delivery with proof of purchase.",
    "Orders in Lagos are delivered within 24–48 hours after confirmation.",
    "Customer support operates Monday to Friday, 9am–5pm WAT.",
    "Products include a 12-month limited warranty covering manufacturing defects.",
]

_EMBEDDING_CACHE: dict[str, list[float]] = {}


def _get_client() -> genai.Client:
    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Add it to your .env file to enable Policy RAG."
        )
    return genai.Client()


def get_embedding(text: str) -> list[float]:
    if text in _EMBEDDING_CACHE:
        return _EMBEDDING_CACHE[text]
    client = _get_client()
    response = client.models.embed_content(model=EMBEDDING_MODEL, contents=text)
    vec = list(response.embeddings[0].values)
    _EMBEDDING_CACHE[text] = vec
    return vec


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm = math.sqrt(sum(a * a for a in vec_a)) * math.sqrt(sum(b * b for b in vec_b))
    return dot / norm if norm else 0.0


def list_knowledge_base() -> list[dict]:
    return [{"index": idx, "content": chunk} for idx, chunk in enumerate(KNOWLEDGE_BASE)]


def add_knowledge_entry(content: str) -> dict:
    cleaned = content.strip()
    if len(cleaned) < 5:
        raise ValueError("Policy entry must be at least 5 characters long.")
    KNOWLEDGE_BASE.append(cleaned)
    return {"index": len(KNOWLEDGE_BASE) - 1, "content": cleaned}


def delete_knowledge_entry(index: int) -> dict:
    if index < 0 or index >= len(KNOWLEDGE_BASE):
        raise IndexError(f"Knowledge base index {index} is out of range.")
    removed = KNOWLEDGE_BASE.pop(index)
    _EMBEDDING_CACHE.pop(removed, None)
    return {"deleted_index": index, "content": removed}


def answer_from_docs(question: str, top_k: int = 2) -> dict:
    if not KNOWLEDGE_BASE:
        return {
            "question": question,
            "matched_sources": [],
            "source_scores": [],
            "answer": "The policy knowledge base is currently empty. Add policy entries first.",
        }

    doc_embeddings = [(chunk, get_embedding(chunk)) for chunk in KNOWLEDGE_BASE]
    q_vec = get_embedding(question)
    ranked = sorted(
        ((cosine_similarity(q_vec, emb), chunk) for chunk, emb in doc_embeddings),
        reverse=True,
    )
    top_ranked = ranked[:top_k]
    top_chunks = [chunk for _, chunk in top_ranked]
    source_scores = [
        {"content": chunk, "score": round(score, 4)} for score, chunk in top_ranked
    ]

    context = "\n".join(f"- {chunk}" for chunk in top_chunks)
    prompt = (
        "Answer ONLY using the provided context. If the answer is not in the "
        "context, say: I don't have that information in our company policies.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    client = _get_client()
    response = client.models.generate_content(model=GENERATION_MODEL, contents=prompt)
    return {
        "question": question,
        "matched_sources": top_chunks,
        "source_scores": source_scores,
        "answer": response.text or "",
    }


if __name__ == "__main__":
    for test_q in [
        "How many days do I have to ask for a refund?",
        "Do you offer international shipping to Mars?",
    ]:
        result = answer_from_docs(test_q)
        print(
            f"Q: {result['question']}\nA: {result['answer']}\nSources: {result['matched_sources']}\n"
        )
