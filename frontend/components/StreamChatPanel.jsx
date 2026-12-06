"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Radio, Square, Send } from "lucide-react";
import { api } from "../lib/api";

export function StreamChatPanel() {
  const [prompt, setPrompt] = useState("");
  const [systemInstruction, setSystemInstruction] = useState(
    "You are a concise, helpful AI automation and customer operations assistant."
  );
  const [temperature, setTemperature] = useState(0.4);
  const [output, setOutput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const abortRef = useRef(null);

  async function handleStream(e) {
    e.preventDefault();
    if (prompt.trim().length < 2) return;

    setError("");
    setOutput("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.streamChat({
        prompt: prompt.trim(),
        system_instruction: systemInstruction.trim(),
        temperature,
        signal: controller.signal,
        onToken: (token) => setOutput((prev) => prev + token),
      });
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleCopy() {
    if (!output) return;
    navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="grid-split">
      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Radio size={18} color="var(--accent)" />
              SSE Live Streaming Studio
            </div>
            <div className="card-subtitle">
              Real-time token-by-token Gemini responses over Server-Sent Events
            </div>
          </div>
          {streaming && <span className="badge badge-accent">Streaming...</span>}
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: "1rem" }}>
            <AlertTriangle size={18} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleStream}>
          <div className="field">
            <label htmlFor="stream-sys">System Instruction (optional)</label>
            <input
              id="stream-sys"
              className="input"
              value={systemInstruction}
              onChange={(e) => setSystemInstruction(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="stream-temp">Temperature: {temperature.toFixed(1)}</label>
            <input
              id="stream-temp"
              type="range"
              min={0}
              max={1.5}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label htmlFor="stream-prompt">Prompt</label>
            <textarea
              id="stream-prompt"
              className="textarea"
              placeholder="Write a prompt to stream live from Gemini..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              required
              minLength={2}
            />
          </div>

          <div style={{ display: "flex", gap: "0.6rem" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={streaming || prompt.trim().length < 2}
            >
              <Send size={15} />
              {streaming ? "Streaming..." : "Start Stream"}
            </button>
            {streaming && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleStop}
              >
                <Square size={14} />
                Stop
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Live Token Output</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCopy}
            disabled={!output}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>

        <div className="stream-box">
          {output || (
            <span style={{ color: "var(--text-muted)" }}>
              Streamed tokens will appear here in real time...
            </span>
          )}
          {streaming && <span className="cursor-blink" />}
        </div>
      </div>
    </div>
  );
}
