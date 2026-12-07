const RENDER_BACKEND_URL = "https://ai-automation-gbco.onrender.com";

export const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL || RENDER_BACKEND_URL
).replace(/\/$/, "");

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, options);
  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const detail =
      typeof data === "object" && data !== null
        ? data.detail || data.message || JSON.stringify(data)
        : data || `Request failed with status ${response.status}`;
    throw new Error(detail);
  }
  return data;
}

export const api = {
  getStatus: () => request("/api/v1/status"),
  getAnalytics: () => request("/api/v1/analytics"),

  triageTicket: (payload) =>
    request("/api/v1/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  triageBatch: (tickets) =>
    request("/api/v1/triage/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tickets }),
    }),

  clearTriageHistory: () =>
    request("/api/v1/triage/history", { method: "DELETE" }),

  askPolicy: (question, top_k = 2) =>
    request("/api/v1/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, top_k }),
    }),

  getKnowledgeBase: () => request("/api/v1/knowledge-base"),

  addKnowledgeEntry: (content) =>
    request("/api/v1/knowledge-base", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    }),

  deleteKnowledgeEntry: (index) =>
    request(`/api/v1/knowledge-base/${index}`, { method: "DELETE" }),

  getAgentTools: () => request("/api/v1/agent/tools"),

  runAgent: (question) =>
    request("/api/v1/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    }),

  getDocuments: () => request("/api/v1/documents"),

  uploadDocument: (file) => {
    const formData = new FormData();
    formData.append("file", file);
    return request("/api/v1/documents/upload", {
      method: "POST",
      body: formData,
    });
  },

  deleteDocument: (filename) =>
    request(`/api/v1/documents/${encodeURIComponent(filename)}`, {
      method: "DELETE",
    }),

  askDocuments: (question, top_k = 5) =>
    request("/api/v1/documents/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, top_k }),
    }),

  async streamChat({ prompt, system_instruction, temperature, signal, onToken }) {
    const response = await fetch(`${API_BASE}/api/v1/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        system_instruction: system_instruction || null,
        temperature,
      }),
      signal,
    });

    if (!response.ok) {
      let msg = `Stream failed with status ${response.status}`;
      try {
        const err = await response.json();
        msg = err.detail || msg;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(msg);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n\n");
      buffer = lines.pop() || "";

      for (const block of lines) {
        const line = block.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return;
        if (payload.startsWith("{")) {
          const parsed = JSON.parse(payload);
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.token) onToken(parsed.token);
        } else {
          onToken(payload);
        }
      }
    }
  },
};
