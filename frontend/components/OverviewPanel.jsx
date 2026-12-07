"use client";

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  FileSearch,
  Inbox,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";

function BreakdownBars({ title, data, total }) {
  const entries = Object.entries(data || {});
  return (
    <div className="card">
      <div className="card-header">
        <span className="card-title">{title}</span>
        <span className="badge badge-neutral">{entries.length} buckets</span>
      </div>
      {entries.length === 0 ? (
        <p className="card-subtitle">No triaged tickets in this session yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
          {entries.map(([key, count]) => {
            const pct = total ? Math.round((count / total) * 100) : 0;
            return (
              <div key={key}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.82rem",
                    marginBottom: "0.3rem",
                  }}
                >
                  <span style={{ textTransform: "capitalize", fontWeight: 500 }}>
                    {key.replaceAll("_", " ")}
                  </span>
                  <span className="mono" style={{ color: "var(--text-secondary)" }}>
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function OverviewPanel({
  analytics,
  status,
  loading,
  error,
  onRefresh,
  onClearHistory,
  onNavigate,
}) {
  const total = analytics?.total_triaged ?? 0;

  return (
    <>
      {error && (
        <div className="alert alert-danger">
          <AlertTriangle size={18} />
          <div>
            <strong>API Error:</strong> {error}
          </div>
        </div>
      )}

      {!error && status && !status.gemini_configured && (
        <div className="alert alert-warning">
          <AlertTriangle size={18} />
          <div>
            <strong>Gemini API key not configured yet:</strong> Add{" "}
            <code className="mono">GEMINI_API_KEY</code> in Vercel Project
            Settings &rarr; Environment Variables (or your local{" "}
            <code className="mono">.env.local</code>) to enable live AI
            responses.
          </div>
        </div>
      )}

      <div className="grid-4">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Tickets Triaged</span>
            <Activity size={16} color="var(--accent)" />
          </div>
          <div className="kpi-value">{total}</div>
          <span className="card-subtitle">Current server session</span>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Auto-Escalated</span>
            <ShieldAlert size={16} color="var(--danger)" />
          </div>
          <div className="kpi-value">{analytics?.escalated_count ?? 0}</div>
          <span className="card-subtitle">
            {analytics?.escalation_rate ?? 0}% escalation rate
          </span>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Avg Confidence</span>
            <CheckCircle2 size={16} color="var(--success)" />
          </div>
          <div className="kpi-value">
            {total ? `${Math.round((analytics?.avg_confidence ?? 0) * 100)}%` : "—"}
          </div>
          <span className="card-subtitle">Structured Gemini output</span>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Policy Knowledge</span>
            <FileSearch size={16} color="var(--accent-2)" />
          </div>
          <div className="kpi-value">{status?.knowledge_base_count ?? 0}</div>
          <span className="card-subtitle">Active RAG snippets</span>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Sparkles size={17} color="var(--accent)" />
              AI Automation Modules
            </div>
            <div className="card-subtitle">
              Jump directly into any live Gemini-powered workflow
            </div>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={loading}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>

        <div className="grid-2">
          {[
            {
              id: "triage",
              icon: ShieldAlert,
              title: "Ticket Triage & Batch Engine",
              desc: "Classify category, urgency, sentiment, tags, auto-escalation, and generate draft replies.",
            },
            {
              id: "rag",
              icon: FileSearch,
              title: "Policy RAG & Knowledge Base",
              desc: "Semantic cosine-similarity search with live policy CRUD and similarity scoring.",
            },
            {
              id: "agent",
              icon: Bot,
              title: "Tool-Calling Support Agent",
              desc: "Autonomous Gemini function calling for orders, refunds, delivery estimates & escalations.",
            },
            {
              id: "stream",
              icon: Radio,
              title: "SSE Streaming Studio",
              desc: "Real-time token-by-token Gemini streaming with custom system prompt & temperature.",
            },
          ].map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.id}
                style={{
                  background: "var(--bg-surface-2)",
                  border: "1px solid var(--border)",
                  borderRadius: 12,
                  padding: "1rem",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div className="card-title" style={{ marginBottom: "0.35rem" }}>
                    <Icon size={16} color="var(--accent)" />
                    {mod.title}
                  </div>
                  <p className="card-subtitle">{mod.desc}</p>
                </div>
                <div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onNavigate(mod.id)}
                  >
                    Open Module
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid-2">
        <BreakdownBars
          title="Category Distribution"
          data={analytics?.by_category}
          total={total}
        />
        <BreakdownBars
          title="Urgency Breakdown"
          data={analytics?.by_urgency}
          total={total}
        />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Recent Triaged Tickets</div>
            <div className="card-subtitle">
              Live session history from <code className="mono">/api/v1/triage</code>
            </div>
          </div>
          {total > 0 && (
            <button className="btn btn-danger btn-sm" onClick={onClearHistory}>
              <Trash2 size={14} />
              Clear Session History
            </button>
          )}
        </div>

        {!analytics?.recent_tickets?.length ? (
          <div className="empty-state">
            <Inbox size={32} />
            <strong>No tickets triaged yet</strong>
            <p className="card-subtitle">
              Run a single or batch triage to populate live analytics and session history.
            </p>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => onNavigate("triage")}
            >
              Go to Ticket Triage
            </button>
          </div>
        ) : (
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
                {analytics.recent_tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="mono">{t.id}</td>
                    <td>
                      <span className="badge badge-accent">
                        {t.analysis.category}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          t.analysis.urgency === "high"
                            ? "badge-danger"
                            : t.analysis.urgency === "medium"
                            ? "badge-warning"
                            : "badge-success"
                        }`}
                      >
                        {t.analysis.urgency}
                      </span>
                    </td>
                    <td style={{ textTransform: "capitalize" }}>
                      {t.analysis.sentiment || "neutral"}
                    </td>
                    <td>{t.analysis.summary}</td>
                    <td>
                      {t.auto_escalated ? (
                        <span className="badge badge-danger">Escalated</span>
                      ) : (
                        <span className="badge badge-neutral">Normal</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
