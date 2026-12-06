"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  FileSearch,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { api } from "../lib/api";

export function PolicyRagPanel({ onKnowledgeChange }) {
  const [question, setQuestion] = useState("");
  const [topK, setTopK] = useState(2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [answerData, setAnswerData] = useState(null);

  const [entries, setEntries] = useState([]);
  const [kbLoading, setKbLoading] = useState(true);
  const [newEntry, setNewEntry] = useState("");
  const [kbError, setKbError] = useState("");

  async function loadKb() {
    setKbLoading(true);
    setKbError("");
    try {
      const data = await api.getKnowledgeBase();
      setEntries(data.items || []);
    } catch (err) {
      setKbError(err.message);
    } finally {
      setKbLoading(false);
    }
  }

  useEffect(() => {
    loadKb();
  }, []);

  async function handleAsk(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await api.askPolicy(question.trim(), topK);
      setAnswerData(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddEntry(e) {
    e.preventDefault();
    setKbError("");
    try {
      await api.addKnowledgeEntry(newEntry.trim());
      setNewEntry("");
      await loadKb();
      onKnowledgeChange?.();
    } catch (err) {
      setKbError(err.message);
    }
  }

  async function handleDeleteEntry(index) {
    setKbError("");
    try {
      await api.deleteKnowledgeEntry(index);
      await loadKb();
      onKnowledgeChange?.();
    } catch (err) {
      setKbError(err.message);
    }
  }

  return (
    <div className="grid-split">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <FileSearch size={18} color="var(--accent)" />
              Policy RAG Q&A
            </div>
            <div className="card-subtitle">
              Grounded answers retrieved via Gemini embeddings & cosine similarity
            </div>
          </div>
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: "1rem" }}>
            <AlertTriangle size={18} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleAsk}>
          <div className="field">
            <label htmlFor="rag-question">Policy Question</label>
            <input
              id="rag-question"
              className="input"
              placeholder="Ask a question about company policies..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              required
              minLength={3}
            />
          </div>

          <div className="field">
            <label htmlFor="top-k">Top-K Retrieved Snippets: {topK}</label>
            <input
              id="top-k"
              type="range"
              min={1}
              max={6}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || question.trim().length < 3}
          >
            <Send size={15} />
            {loading ? "Retrieving & Answering..." : "Ask Knowledge Base"}
          </button>
        </form>

        {answerData && (
          <div
            style={{
              marginTop: "1.25rem",
              paddingTop: "1.25rem",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div className="card-subtitle" style={{ marginBottom: "0.35rem" }}>
              Grounded Answer
            </div>
            <p
              style={{
                background: "var(--bg-surface-2)",
                border: "1px solid var(--border)",
                borderRadius: 12,
                padding: "1rem",
                marginBottom: "1rem",
                whiteSpace: "pre-wrap",
              }}
            >
              {answerData.answer}
            </p>

            <div className="card-subtitle" style={{ marginBottom: "0.5rem" }}>
              Matched Policy Sources
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {(answerData.source_scores?.length
                ? answerData.source_scores
                : answerData.matched_sources.map((c) => ({ content: c, score: null }))
              ).map((src, i) => (
                <div
                  key={i}
                  style={{
                    background: "var(--bg-input)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "0.7rem 0.85rem",
                    fontSize: "0.84rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "0.75rem",
                  }}
                >
                  <span>{src.content}</span>
                  {src.score !== null && (
                    <span className="badge badge-accent mono">
                      {(src.score * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <BookOpen size={17} color="var(--accent-2)" />
              Active Knowledge Base
            </div>
            <div className="card-subtitle">
              Add or remove policy snippets dynamically
            </div>
          </div>
          <span className="badge badge-neutral">{entries.length} entries</span>
        </div>

        {kbError && (
          <div className="alert alert-danger" style={{ marginBottom: "0.85rem" }}>
            <AlertTriangle size={16} />
            <span>{kbError}</span>
          </div>
        )}

        <form onSubmit={handleAddEntry} style={{ marginBottom: "1rem" }}>
          <div className="field">
            <label htmlFor="new-policy">Add New Policy Snippet</label>
            <textarea
              id="new-policy"
              className="textarea"
              style={{ minHeight: 75 }}
              placeholder="e.g., Express same-day delivery is available for orders placed before 2pm WAT."
              value={newEntry}
              onChange={(e) => setNewEntry(e.target.value)}
              minLength={5}
              required
            />
          </div>
          <button
            type="submit"
            className="btn btn-secondary btn-sm"
            disabled={newEntry.trim().length < 5}
          >
            <Plus size={14} />
            Add Policy
          </button>
        </form>

        {kbLoading ? (
          <p className="card-subtitle">Loading knowledge base...</p>
        ) : entries.length === 0 ? (
          <p className="card-subtitle">No policy entries yet. Add one above.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {entries.map((entry) => (
              <div
                key={entry.index}
                style={{
                  background: "var(--bg-surface-2)",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "0.7rem 0.85rem",
                  fontSize: "0.83rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "0.6rem",
                }}
              >
                <span>{entry.content}</span>
                <button
                  type="button"
                  className="btn btn-danger btn-icon"
                  title="Delete entry"
                  onClick={() => handleDeleteEntry(entry.index)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
