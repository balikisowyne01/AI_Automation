"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Database,
  FileSearch,
  Menu,
  Moon,
  Radio,
  ShieldAlert,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { OverviewPanel } from "../components/OverviewPanel";
import { TriagePanel } from "../components/TriagePanel";
import { PolicyRagPanel } from "../components/PolicyRagPanel";
import { AgentPanel } from "../components/AgentPanel";
import { PdfRagPanel } from "../components/PdfRagPanel";
import { StreamChatPanel } from "../components/StreamChatPanel";

const NAV_ITEMS = [
  { id: "overview", label: "Overview & Analytics", icon: Activity },
  { id: "triage", label: "Ticket Triage", icon: ShieldAlert },
  { id: "rag", label: "Policy RAG & KB", icon: FileSearch },
  { id: "agent", label: "Support Agent", icon: Bot },
  { id: "pdf", label: "PDF Hybrid RAG", icon: Database },
  { id: "stream", label: "Streaming Studio", icon: Radio },
];

export default function HomePage() {
  const [activeTab, setActiveTab] = useState("overview");
  const [theme, setTheme] = useState("dark");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [status, setStatus] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState("");

  useEffect(() => {
    const saved = localStorage.getItem("ai-workbench-theme");
    if (saved === "light" || saved === "dark") {
      setTheme(saved);
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("ai-workbench-theme", theme);
  }, [theme]);

  const refreshTelemetry = useCallback(async () => {
    setLoadingMeta(true);
    setMetaError("");
    try {
      const [statusData, analyticsData] = await Promise.all([
        api.getStatus(),
        api.getAnalytics(),
      ]);
      setStatus(statusData);
      setAnalytics(analyticsData);
    } catch (err) {
      setMetaError(err.message);
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    refreshTelemetry();
  }, [refreshTelemetry]);

  async function handleClearHistory() {
    try {
      await api.clearTriageHistory();
      await refreshTelemetry();
    } catch (err) {
      setMetaError(err.message);
    }
  }

  function handleSelectTab(tabId) {
    setActiveTab(tabId);
    setMobileMenuOpen(false);
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenuOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-icon">
            <Sparkles size={20} />
          </div>
          <div>
            <div className="brand-title">AI Automation</div>
            <div className="brand-sub">Next.js Support Suite</div>
          </div>
        </div>

        <nav className="nav-list" aria-label="Workspace modules">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeTab === item.id ? "active" : ""}`}
                onClick={() => handleSelectTab(item.id)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="status-box">
            <div className="status-row">
              <span>FastAPI Backend</span>
              <span
                className={`dot ${
                  status ? "ok" : loadingMeta ? "warn" : "err"
                }`}
              />
            </div>
            <div className="status-row">
              <span>Gemini API Key</span>
              <span
                className={`dot ${
                  status?.gemini_configured ? "ok" : status ? "warn" : "err"
                }`}
              />
            </div>
            <div className="status-row">
              <span>pgvector DB</span>
              <span
                className={`dot ${
                  status?.pgvector_configured ? "ok" : status ? "warn" : "err"
                }`}
              />
            </div>
            {status?.model && (
              <div
                className="mono"
                style={{
                  fontSize: "0.7rem",
                  color: "var(--text-muted)",
                  marginTop: "0.2rem",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {status.model}
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-secondary btn-icon mobile-menu-btn"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <h1 className="topbar-title">{currentNav.label}</h1>
          </div>

          <div className="topbar-actions">
            <span
              className={`badge ${
                status
                  ? "badge-success"
                  : loadingMeta
                  ? "badge-warning"
                  : "badge-danger"
              }`}
            >
              <span
                className={`dot ${
                  status ? "ok" : loadingMeta ? "warn" : "err"
                }`}
              />
              {status
                ? "API Connected"
                : loadingMeta
                ? "Connecting to Render..."
                : "API Offline"}
            </span>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
              <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
            </button>
          </div>
        </header>

        <main className="content">
          {activeTab === "overview" && (
            <OverviewPanel
              analytics={analytics}
              status={status}
              loading={loadingMeta}
              error={metaError}
              onRefresh={refreshTelemetry}
              onClearHistory={handleClearHistory}
              onNavigate={handleSelectTab}
            />
          )}
          {activeTab === "triage" && (
            <TriagePanel onTriageComplete={refreshTelemetry} />
          )}
          {activeTab === "rag" && (
            <PolicyRagPanel onKnowledgeChange={refreshTelemetry} />
          )}
          {activeTab === "agent" && (
            <AgentPanel onAgentTurn={refreshTelemetry} />
          )}
          {activeTab === "pdf" && <PdfRagPanel />}
          {activeTab === "stream" && <StreamChatPanel />}
        </main>
      </div>
    </div>
  );
}
