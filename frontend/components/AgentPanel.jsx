"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Bot, Send, Trash2, Wrench } from "lucide-react";
import { api } from "../lib/api";

export function AgentPanel({ onAgentTurn }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [tools, setTools] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .getAgentTools()
      .then((data) => setTools(data.tools || []))
      .catch(() => setTools([]));
  }, []);

  async function handleSend(e) {
    e.preventDefault();
    const prompt = question.trim();
    if (prompt.length < 2) return;

    setError("");
    setQuestion("");
    setMessages((prev) => [...prev, { role: "user", text: prompt }]);
    setLoading(true);

    try {
      const res = await api.runAgent(prompt);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.answer,
          toolsUsed: res.tools_used || [],
        },
      ]);
      onAgentTurn?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid-split">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Bot size={18} color="var(--accent)" />
              Tool-Calling Support Agent
            </div>
            <div className="card-subtitle">
              Gemini autonomously selects and executes backend Python tools
            </div>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setMessages([])}
            >
              <Trash2 size={14} />
              Clear Chat
            </button>
          )}
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: "1rem" }}>
            <AlertTriangle size={18} />
            <span>{error}</span>
          </div>
        )}

        <div className="chat-list" style={{ marginBottom: "1rem" }}>
          {messages.length === 0 ? (
            <div className="empty-state">
              <Bot size={32} />
              <strong>Start a support agent conversation</strong>
              <p className="card-subtitle">
                Ask about order status, refund eligibility, delivery timelines, or escalate an issue.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={idx} className={`chat-msg ${msg.role}`}>
                <div
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 600,
                    color: "var(--text-muted)",
                    marginBottom: "0.3rem",
                    textTransform: "uppercase",
                  }}
                >
                  {msg.role === "user" ? "Customer" : "Support Agent"}
                </div>
                <div>{msg.text}</div>
                {msg.toolsUsed?.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "0.35rem",
                      marginTop: "0.6rem",
                    }}
                  >
                    {msg.toolsUsed.map((tool) => (
                      <span key={tool} className="badge badge-accent mono">
                        <Wrench size={11} />
                        {tool}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSend} style={{ display: "flex", gap: "0.6rem" }}>
          <input
            className="input"
            placeholder="Ask the agent (e.g., Check order QDF-8821 or estimate delivery to Abuja)..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loading}
            required
            minLength={2}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || question.trim().length < 2}
          >
            <Send size={15} />
            {loading ? "Running..." : "Send"}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Wrench size={17} color="var(--accent-2)" />
              Registered Backend Tools
            </div>
            <div className="card-subtitle">
              Loaded dynamically from <code className="mono">/api/v1/agent/tools</code>
            </div>
          </div>
          <span className="badge badge-neutral">{tools.length} tools</span>
        </div>

        {tools.length === 0 ? (
          <p className="card-subtitle">
            Connect to the FastAPI backend to inspect available agent tools.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {tools.map((tool) => (
              <div
                key={tool.name}
                style={{
                  background: "var(--bg-surface-2)",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "0.8rem",
                }}
              >
                <div
                  className="mono"
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "var(--accent)",
                    marginBottom: "0.25rem",
                  }}
                >
                  {tool.name}()
                </div>
                <div className="card-subtitle">{tool.description}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
