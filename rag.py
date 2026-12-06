import math

from dotenv import load_dotenv
from google import genai

# Load GEMINI_API_KEY from .env into the environment before creating the client
load_dotenv()
client = genai.Client()

EMBEDDING_MODEL = "gemini-embedding-001"
GENERATION_MODEL = "gemini-3.5-flash-lite"

KNOWLEDGE_BASE = [
    "Refund requests are accepted within 7 days of delivery with proof of purchase.",
    "Orders in Lagos are delivered within 24–48 hours after confirmation.",
    "Customer support operates Monday to Friday, 9am–5pm WAT.",
    "Products include a 12-month limited warranty covering manufacturing defects.",
]


def get_embedding(text: str) -> list[float]:
    # Embeddings turn text into lists of numbers that capture meaning for search
    response = client.models.embed_content(model=EMBEDDING_MODEL, contents=text)
    return response.embeddings[0].values


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    # Cosine similarity measures how closely two vectors point in the same direction
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm = math.sqrt(sum(a * a for a in vec_a)) * math.sqrt(sum(b * b for b in vec_b))
    return dot / norm if norm else 0.0


def answer_from_docs(question: str, top_k: int = 2) -> dict:
    # Grounding feeds only the closest policy snippets so answers stay factual
    doc_embeddings = [(chunk, get_embedding(chunk)) for chunk in KNOWLEDGE_BASE]
    q_vec = get_embedding(question)
    ranked = sorted(
        ((cosine_similarity(q_vec, emb), chunk) for chunk, emb in doc_embeddings),
        reverse=True,
    )
    top_chunks = [chunk for _, chunk in ranked[:top_k]]
    context = "\n".join(f"- {chunk}" for chunk in top_chunks)
    prompt = (
        "Answer ONLY using the provided context. If the answer is not in the "
        "context, say: I don't have that information in our company policies.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}"
    )
    response = client.models.generate_content(model=GENERATION_MODEL, contents=prompt)
    return {"question": question, "matched_sources": top_chunks, "answer": response.text}


if __name__ == "__main__":
    for test_q in [
        "How many days do I have to ask for a refund?",
        "Do you offer international shipping to Mars?",
    ]:
        result = answer_from_docs(test_q)
        print(f"Q: {result['question']}\nA: {result['answer']}\nSources: {result['matched_sources']}\n")