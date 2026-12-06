import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Database,
  FileText,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../api";

export function PdfRagPanel() {
  const fileInputRef = useRef(null);
  const [configured, setConfigured] = useState(true);
  const [documents, setDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState("");
  const [error, setError] = useState("");

  const [question, setQuestion] = useState("");
  const [topK, setTopK] = useState(5);
  const [asking, setAsking] = useState(false);
  const [answerData, setAnswerData] = useState(null);

  async function loadDocuments() {
    setLoadingDocs(true);
    setError("");
    try {
      const data = await api.getDocuments();
      setConfigured(Boolean(data.configured));
      setDocuments(data.documents || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingDocs(false);
    }
  }

  useEffect(() => {
    loadDocuments();
  }, []);

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setUploadMsg("");
    setUploading(true);
    try {
      const res = await api.uploadDocument(file);
      setUploadMsg(
        `Indexed "${res.filename}" (${res.chunks_stored} chunks across ${res.pages} page(s)).`
      );
      await loadDocuments();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleDeleteDoc(filename) {
    setError("");
    try {
      await api.deleteDocument(filename);
      await loadDocuments();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAsk(e) {
    e.preventDefault();
    setError("");
    setAsking(true);
    try {
      const res = await api.askDocuments(question.trim(), topK);
      setAnswerData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setAsking(false);
    }
  }

  return (
    <>
      {!configured && (
        <div className="alert alert-warning">
          <Database size={18} />
          <div>
            <strong>PostgreSQL + pgvector not configured:</strong> Set{" "}
            <code className="mono">DATABASE_URL</code> in your backend{" "}
            <code className="mono">.env</code> to enable PDF ingestion and hybrid
            vector + full-text search.
          </div>
        </div>
      )}

      {error && (
        <div className="alert alert-danger">
          <AlertTriangle size={18} />
          <span>{error}</span>
        </div>
      )}

      {uploadMsg && (
        <div className="alert alert-success">
          <FileText size={18} />
          <span>{uploadMsg}</span>
        </div>
      )}

      <div className="grid-split">
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <Database size={18} color="var(--accent)" />
                Hybrid PDF RAG Q&A (pgvector)
              </div>
              <div className="card-subtitle">
                Combines 768-dim Gemini embeddings with PostgreSQL full-text keyword boost
              </div>
            </div>
          </div>

          <form onSubmit={handleAsk}>
            <div className="field">
              <label htmlFor="pdf-q">Ask Your Uploaded PDFs</label>
              <input
                id="pdf-q"
                className="input"
                placeholder="Ask a question grounded in your indexed PDF documents..."
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={!configured || asking}
                required
                minLength={3}
              />
            </div>

            <div className="field">
              <label htmlFor="pdf-topk">Top-K Chunks: {topK}</label>
              <input
                id="pdf-topk"
                type="range"
                min={1}
                max={10}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                disabled={!configured}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={!configured || asking || question.trim().length < 3}
            >
              <Send size={15} />
              {asking ? "Searching pgvector..." : "Ask PDF Knowledge Base"}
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
                Answer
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

              {answerData.matched_sources?.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                  {answerData.matched_sources.map((src, i) => (
                    <span key={i} className="badge badge-accent mono">
                      {src.filename} #{src.chunk_index}
                      {src.similarity !== undefined ? ` (${src.similarity})` : ""}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <Upload size={17} color="var(--accent-2)" />
                PDF Document Store
              </div>
              <div className="card-subtitle">
                Idempotent chunking & embedding into PostgreSQL
              </div>
            </div>
            <span className="badge badge-neutral">{documents.length} files</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            style={{ display: "none" }}
            onChange={handleFileSelect}
          />

          <div
            className="dropzone"
            onClick={() => configured && !uploading && fileInputRef.current?.click()}
            style={{ marginBottom: "1rem", opacity: configured ? 1 : 0.6 }}
          >
            <Upload size={24} color="var(--accent)" style={{ marginBottom: "0.4rem" }} />
            <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>
              {uploading ? "Ingesting & Embedding PDF..." : "Click to upload a PDF"}
            </div>
            <div className="card-subtitle">
              Text is extracted, chunked (500 chars, 80 overlap), and embedded via Gemini
            </div>
          </div>

          {loadingDocs ? (
            <p className="card-subtitle">Loading indexed documents...</p>
          ) : documents.length === 0 ? (
            <p className="card-subtitle">
              No PDF documents indexed yet.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
              {documents.map((doc) => (
                <div
                  key={doc.filename}
                  style={{
                    background: "var(--bg-surface-2)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "0.7rem 0.85rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.6rem",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                      {doc.filename}
                    </div>
                    <div className="card-subtitle mono">
                      {doc.chunk_count} vector chunks
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-icon"
                    title="Delete document"
                    onClick={() => handleDeleteDoc(doc.filename)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
