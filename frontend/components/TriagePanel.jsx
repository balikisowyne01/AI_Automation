"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Layers,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../lib/api";

export function TriagePanel({ onTriageComplete }) {
  const [mode, setMode] = useState("single");
  const [customerEmail, setCustomerEmail] = useState("");
  const [message, setMessage] = useState("");
  const [batchText, setBatchText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [batchResult, setBatchResult] = useState(null);
  const [copied, setCopied] = useState(false);

  async function handleSingleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await api.triageTicket({
        message: message.trim(),
        customer_email: customerEmail.trim() || null,
      });
      setResult(data);
      onTriageComplete?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleBatchSubmit(e) {
    e.preventDefault();
    const lines = batchText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length >= 5);
    if (lines.length === 0) {
      setError("Enter at least one ticket line (5+ characters each).");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const data = await api.triageBatch(lines.map((line) => ({ message: line })));
      setBatchResult(data);
      onTriageComplete?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleCopyReply(text) {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function exportBatchCsv() {
    if (!batchResult?.results?.length) return;
    const headers = [
      "ID",
      "Category",
      "Urgency",
      "Sentiment",
      "Escalated",
      "Confidence",
      "Summary",
      "Suggested Reply",
    ];
    const rows = batchResult.results.map((r) => [
      r.id,
      r.analysis.category,
      r.analysis.urgency,
      r.analysis.sentiment,
      r.auto_escalated,
      r.analysis.confidence,
      `"${(r.analysis.summary || "").replaceAll('"', '""')}"`,
      `"${(r.analysis.suggested_reply || "").replaceAll('"', '""')}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "triage_batch_results.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <ShieldAlert size={18} color="var(--accent)" />
              Structured Ticket Triage Engine
            </div>
            <div className="card-subtitle">
              Pydantic-validated classification, sentiment, auto-escalation & reply drafting
            </div>
          </div>
          <div className="segmented">
            <button
              type="button"
              className={mode === "single" ? "active" : ""}
              onClick={() => setMode("single")}
            >
              Single Ticket
            </button>
            <button
              type="button"
              className={mode === "batch" ? "active" : ""}
              onClick={() => setMode("batch")}
            >
              Batch Triage
            </button>
          </div>
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: "1rem" }}>
            <AlertTriangle size={18} />
            <span>{error}</span>
          </div>
        )}

        {mode === "single" ? (
          <form onSubmit={handleSingleSubmit}>
            <div className="field">
              <label htmlFor="customer-email">Customer Email (optional)</label>
              <input
                id="customer-email"
                type="email"
                className="input"
                placeholder="customer@company.com"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="ticket-message">Customer Support Message</label>
              <textarea
                id="ticket-message"
                className="textarea"
                placeholder="Paste a real customer support message (minimum 5 characters)..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
                minLength={5}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || message.trim().length < 5}
            >
              <Send size={15} />
              {loading ? "Analyzing Ticket..." : "Run AI Triage"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleBatchSubmit}>
            <div className="field">
              <label htmlFor="batch-tickets">
                Multiple Support Tickets (one ticket per line, up to 25)
              </label>
              <textarea
                id="batch-tickets"
                className="textarea"
                style={{ minHeight: 150 }}
                placeholder="Paste one customer ticket per line..."
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                required
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || !batchText.trim()}
            >
              <Layers size={15} />
              {loading ? "Processing Batch..." : "Run Concurrent Batch Triage"}
            </button>
          </form>
        )}
      </div>

      {mode === "single" && result && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Sparkles size={17} color="var(--accent)" />
              Triage Result <span className="mono">({result.id})</span>
            </div>
            {result.auto_escalated ? (
              <span className="badge badge-danger">Auto-Escalated</span>
            ) : (
              <span className="badge badge-success">Standard Queue</span>
            )}
          </div>

          {result.auto_escalated && (
            <div className="alert alert-danger" style={{ marginBottom: "1rem" }}>
              <AlertTriangle size={18} />
              <span>
                High-priority escalation triggered. Route immediately to senior support.
              </span>
            </div>
          )}

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.5rem",
              marginBottom: "1rem",
            }}
          >
            <span className="badge badge-accent">
              Category: {result.analysis.category}
            </span>
            <span
              className={`badge ${
                result.analysis.urgency === "high"
                  ? "badge-danger"
                  : result.analysis.urgency === "medium"
                  ? "badge-warning"
                  : "badge-success"
              }`}
            >
              Urgency: {result.analysis.urgency}
            </span>
            <span className="badge badge-neutral">
              Sentiment: {result.analysis.sentiment}
            </span>
            <span className="badge badge-neutral mono">
              Confidence: {Math.round((result.analysis.confidence || 0) * 100)}%
            </span>
          </div>

          <div style={{ marginBottom: "1rem" }}>
            <div className="card-subtitle" style={{ marginBottom: "0.25rem" }}>
              Summary
            </div>
            <p style={{ fontWeight: 500 }}>{result.analysis.summary}</p>
          </div>

          {result.analysis.tags?.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.4rem",
                marginBottom: "1rem",
              }}
            >
              {result.analysis.tags.map((tag) => (
                <span key={tag} className="badge badge-neutral mono">
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {result.analysis.suggested_reply && (
            <div
              style={{
                background: "var(--bg-surface-2)",
                border: "1px solid var(--border)",
                borderRadius: 12,
                padding: "1rem",
              }}
            >
              <div className="card-header" style={{ marginBottom: "0.5rem" }}>
                <span className="card-title" style={{ fontSize: "0.86rem" }}>
                  Suggested Customer Reply
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleCopyReply(result.analysis.suggested_reply)}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Copied" : "Copy Reply"}
                </button>
              </div>
              <p style={{ fontSize: "0.88rem", color: "var(--text-primary)" }}>
                {result.analysis.suggested_reply}
              </p>
            </div>
          )}
        </div>
      )}

      {mode === "batch" && batchResult && (
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                Batch Summary ({batchResult.total} tickets)
              </div>
              <div className="card-subtitle">
                {batchResult.escalated_count} auto-escalated
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={exportBatchCsv}
            >
              <Download size={14} />
              Export CSV
            </button>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Category</th>
                  <th>Urgency</th>
                  <th>Sentiment</th>
                  <th>Summary</th>
                  <th>Escalated</th>
                </tr>
              </thead>
              <tbody>
                {batchResult.results.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td>
                    <td>
                      <span className="badge badge-accent">
                        {r.analysis.category}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          r.analysis.urgency === "high"
                            ? "badge-danger"
                            : r.analysis.urgency === "medium"
                            ? "badge-warning"
                            : "badge-success"
                        }`}
                      >
                        {r.analysis.urgency}
                      </span>
                    </td>
                    <td style={{ textTransform: "capitalize" }}>
                      {r.analysis.sentiment}
                    </td>
                    <td>{r.analysis.summary}</td>
                    <td>
                      {r.auto_escalated ? (
                        <span className="badge badge-danger">Yes</span>
                      ) : (
                        <span className="badge badge-neutral">No</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
