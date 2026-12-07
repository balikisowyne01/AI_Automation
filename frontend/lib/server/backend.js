import { GoogleGenAI, Type } from "@google/genai";
import pg from "pg";
import { extractText } from "unpdf";

const { Pool } = pg;

export const GENERATION_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
export const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";

const DEFAULT_POLICIES = [
  "Refund requests are accepted within 7 days of delivery with proof of purchase.",
  "Orders in Lagos are delivered within 24–48 hours after confirmation.",
  "Customer support operates Monday to Friday, 9am–5pm WAT.",
  "Products include a 12-month limited warranty covering manufacturing defects.",
];

const SAMPLE_ORDERS = {
  "QDF-8821": {
    status: "In Transit",
    eta: "Tomorrow by 4:00 PM",
    amount_ngn: 45000,
    city: "Lagos",
  },
  "QDF-9004": {
    status: "Delivered",
    eta: "Delivered yesterday",
    amount_ngn: 18500,
    city: "Abuja",
  },
};

function getStore() {
  if (!globalThis.__aiAutomationStore) {
    globalThis.__aiAutomationStore = {
      triageHistory: [],
      escalationTickets: [],
      knowledgeBase: [...DEFAULT_POLICIES],
      embeddingCache: new Map(),
      pgPool: null,
    };
  }
  return globalThis.__aiAutomationStore;
}

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
}

export function isPgvectorConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add GEMINI_API_KEY to your Vercel Environment Variables (or local .env.local)."
    );
  }
  return new GoogleGenAI({ apiKey });
}

function getPgPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Add PostgreSQL + pgvector DATABASE_URL to your environment variables to use PDF RAG."
    );
  }
  const store = getStore();
  if (!store.pgPool) {
    store.pgPool = new Pool({
      connectionString,
      max: 5,
      ssl:
        connectionString.includes("localhost") ||
        connectionString.includes("127.0.0.1")
          ? false
          : { rejectUnauthorized: false },
    });
  }
  return store.pgPool;
}

function randomHexId(prefix) {
  const hex = Math.random().toString(16).slice(2, 8).toUpperCase().padEnd(6, "0");
  return `${prefix}-${hex}`;
}

// ===================== Status =====================
export function getSystemStatus() {
  const store = getStore();
  return {
    status: "ok",
    version: "2.0.0",
    gemini_configured: isGeminiConfigured(),
    pgvector_configured: isPgvectorConfigured(),
    model: GENERATION_MODEL,
    embedding_model: EMBEDDING_MODEL,
    knowledge_base_count: store.knowledgeBase.length,
    available_tools: getAvailableTools(),
    session_triage_count: store.triageHistory.length,
    session_escalation_count: store.escalationTickets.length,
  };
}

// ===================== Triage & Analytics =====================
const TICKET_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    category: {
      type: Type.STRING,
      enum: ["billing", "bug", "feature_request", "account"],
      description: "Primary support topic",
    },
    urgency: {
      type: Type.STRING,
      enum: ["low", "medium", "high"],
      description: "How fast a human or workflow must respond",
    },
    summary: {
      type: Type.STRING,
      description: "One-sentence summary of the ticket",
    },
    requires_escalation: {
      type: Type.BOOLEAN,
      description: "True when urgency is high or account/billing access is blocked",
    },
    sentiment: {
      type: Type.STRING,
      enum: ["positive", "neutral", "frustrated", "angry"],
      description: "Detected emotional tone of the customer message",
    },
    confidence: {
      type: Type.NUMBER,
      description: "Model confidence score between 0.0 and 1.0",
    },
    suggested_reply: {
      type: Type.STRING,
      description:
        "Concise, empathetic draft reply a support agent can send to the customer",
    },
    tags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Up to 4 short lowercase keyword tags describing the issue",
    },
  },
  required: [
    "category",
    "urgency",
    "summary",
    "requires_escalation",
    "sentiment",
    "confidence",
    "suggested_reply",
    "tags",
  ],
};

export async function analyzeCustomerMessage(ticketText) {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents:
      "Triage this customer support ticket. Classify its category, urgency, " +
      "sentiment, confidence (0-1), tags (up to 4 short keywords), whether it " +
      "requires escalation, provide a one-sentence summary, and draft a concise, " +
      "helpful suggested_reply.\n\n" +
      `Ticket:\n${ticketText}`,
    config: {
      responseMimeType: "application/json",
      responseSchema: TICKET_ANALYSIS_SCHEMA,
      temperature: 0.1,
    },
  });

  const parsed = JSON.parse(response.text || "{}");
  return {
    category: parsed.category || "account",
    urgency: parsed.urgency || "medium",
    summary: parsed.summary || "",
    requires_escalation: Boolean(parsed.requires_escalation),
    sentiment: parsed.sentiment || "neutral",
    confidence: Math.min(1, Math.max(0, Number(parsed.confidence ?? 0.9))),
    suggested_reply: parsed.suggested_reply || "",
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 4) : [],
  };
}

export function recordTriage({ message, customer_email = null }, analysis) {
  const store = getStore();
  const auto_escalated =
    Boolean(analysis.requires_escalation) ||
    String(analysis.urgency).toLowerCase() === "high";

  const record = {
    id: randomHexId("TRG"),
    created_at: new Date().toISOString(),
    customer_email: customer_email || null,
    message,
    analysis,
    auto_escalated,
  };

  store.triageHistory.unshift(record);
  if (store.triageHistory.length > 200) {
    store.triageHistory.length = 200;
  }
  return record;
}

export async function triageSingleTicket({ message, customer_email = null }) {
  const analysis = await analyzeCustomerMessage(message);
  return recordTriage({ message, customer_email }, analysis);
}

export async function triageBatchTickets(tickets) {
  const results = await Promise.all(
    tickets.map((t) =>
      triageSingleTicket({
        message: t.message,
        customer_email: t.customer_email || null,
      })
    )
  );

  const by_category = {};
  const by_urgency = {};
  let escalated_count = 0;

  for (const r of results) {
    by_category[r.analysis.category] =
      (by_category[r.analysis.category] || 0) + 1;
    by_urgency[r.analysis.urgency] = (by_urgency[r.analysis.urgency] || 0) + 1;
    if (r.auto_escalated) escalated_count += 1;
  }

  return {
    total: results.length,
    escalated_count,
    by_category,
    by_urgency,
    results,
  };
}

export function getTriageHistory(limit = 50) {
  const store = getStore();
  const capped = Math.max(1, Math.min(Number(limit) || 50, 200));
  return {
    total: store.triageHistory.length,
    items: store.triageHistory.slice(0, capped),
  };
}

export function clearTriageHistory() {
  const store = getStore();
  const cleared = store.triageHistory.length;
  store.triageHistory = [];
  return { cleared };
}

export function getAnalytics() {
  const store = getStore();
  const history = store.triageHistory;
  const total = history.length;
  let escalated = 0;
  let confidenceSum = 0;
  const by_category = {};
  const by_urgency = {};
  const by_sentiment = {};

  for (const item of history) {
    if (item.auto_escalated) escalated += 1;
    const cat = item.analysis.category;
    const urg = item.analysis.urgency;
    const sent = item.analysis.sentiment || "neutral";
    by_category[cat] = (by_category[cat] || 0) + 1;
    by_urgency[urg] = (by_urgency[urg] || 0) + 1;
    by_sentiment[sent] = (by_sentiment[sent] || 0) + 1;
    confidenceSum += Number(item.analysis.confidence || 0);
  }

  return {
    total_triaged: total,
    escalated_count: escalated,
    escalation_rate: total ? Number(((escalated / total) * 100).toFixed(1)) : 0.0,
    avg_confidence: total ? Number((confidenceSum / total).toFixed(3)) : 0.0,
    by_category,
    by_urgency,
    by_sentiment,
    agent_escalations: store.escalationTickets.slice(-20),
    recent_tickets: history.slice(0, 10),
  };
}

// ===================== Policy RAG & Knowledge Base =====================
async function getCachedEmbedding(text) {
  const store = getStore();
  if (store.embeddingCache.has(text)) {
    return store.embeddingCache.get(text);
  }
  const ai = getClient();
  const res = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
  });
  const vec = res.embeddings?.[0]?.values || [];
  store.embeddingCache.set(text, vec);
  return vec;
}

function cosineSimilarity(vecA, vecB) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(vecA.length, vecB.length);
  for (let i = 0; i < len; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom ? dot / denom : 0;
}

export function listKnowledgeBase() {
  const store = getStore();
  return store.knowledgeBase.map((content, index) => ({ index, content }));
}

export function addKnowledgeEntry(content) {
  const cleaned = String(content || "").trim();
  if (cleaned.length < 5) {
    throw new Error("Policy entry must be at least 5 characters long.");
  }
  const store = getStore();
  store.knowledgeBase.push(cleaned);
  return { index: store.knowledgeBase.length - 1, content: cleaned };
}

export function deleteKnowledgeEntry(index) {
  const store = getStore();
  if (index < 0 || index >= store.knowledgeBase.length || Number.isNaN(index)) {
    const err = new Error(`Knowledge base index ${index} is out of range.`);
    err.status = 404;
    throw err;
  }
  const [removed] = store.knowledgeBase.splice(index, 1);
  store.embeddingCache.delete(removed);
  return { deleted_index: index, content: removed };
}

export async function answerFromDocs(question, topK = 2) {
  const store = getStore();
  if (store.knowledgeBase.length === 0) {
    return {
      question,
      matched_sources: [],
      source_scores: [],
      answer: "The policy knowledge base is currently empty. Add policy entries first.",
    };
  }

  const [docVecs, qVec] = await Promise.all([
    Promise.all(
      store.knowledgeBase.map(async (chunk) => ({
        chunk,
        emb: await getCachedEmbedding(chunk),
      }))
    ),
    getCachedEmbedding(question),
  ]);

  const ranked = docVecs
    .map(({ chunk, emb }) => ({
      content: chunk,
      score: cosineSimilarity(qVec, emb),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  const matched_sources = ranked.map((r) => r.content);
  const source_scores = ranked.map((r) => ({
    content: r.content,
    score: Number(r.score.toFixed(4)),
  }));

  const context = matched_sources.map((c) => `- ${c}`).join("\n");
  const prompt =
    "Answer ONLY using the provided context. If the answer is not in the " +
    "context, say: I don't have that information in our company policies.\n\n" +
    `Context:\n${context}\n\nQuestion: ${question}`;

  const ai = getClient();
  const res = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents: prompt,
  });

  return {
    question,
    matched_sources,
    source_scores,
    answer: res.text || "",
  };
}

// ===================== Multi-Tool Support Agent =====================
const TOOL_DEFINITIONS = [
  {
    name: "check_order_status",
    description:
      "Look up an e-commerce order's delivery status, ETA, and amount by order ID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        order_id: {
          type: Type.STRING,
          description: "Order identifier such as QDF-8821",
        },
      },
      required: ["order_id"],
    },
    execute: ({ order_id }) => {
      const key = String(order_id || "").toUpperCase();
      return SAMPLE_ORDERS[key] || { error: "Order not found" };
    },
  },
  {
    name: "check_refund_eligibility",
    description:
      "Check whether an order is eligible for a refund under the 7-day return policy.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        order_id: { type: Type.STRING, description: "Order identifier" },
        days_since_delivery: {
          type: Type.NUMBER,
          description: "Number of days elapsed since the order was delivered",
        },
      },
      required: ["order_id", "days_since_delivery"],
    },
    execute: ({ order_id, days_since_delivery }) => {
      const key = String(order_id || "").toUpperCase();
      const order = SAMPLE_ORDERS[key];
      const days = Number(days_since_delivery);
      if (!order) {
        return { eligible: false, reason: `Order ${key} was not found.` };
      }
      if (days < 0) {
        return {
          eligible: false,
          reason: "days_since_delivery cannot be negative.",
        };
      }
      if (days <= 7) {
        return {
          eligible: true,
          order_id: key,
          refundable_amount_ngn: order.amount_ngn,
          reason: "Within the 7-day refund window with proof of purchase.",
        };
      }
      return {
        eligible: false,
        order_id: key,
        reason: `Order was delivered ${days} days ago, outside the 7-day refund policy.`,
      };
    },
  },
  {
    name: "estimate_delivery_time",
    description:
      "Estimate standard delivery duration and fee based on the destination city.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        city: { type: Type.STRING, description: "Destination city name" },
      },
      required: ["city"],
    },
    execute: ({ city }) => {
      const normalized = String(city || "").trim().toLowerCase();
      if (normalized.includes("lagos")) {
        return {
          city,
          estimated_window: "24-48 hours",
          shipping_fee_ngn: 2500,
        };
      }
      if (
        ["abuja", "port harcourt", "ibadan"].some((hub) =>
          normalized.includes(hub)
        )
      ) {
        return {
          city,
          estimated_window: "2-4 business days",
          shipping_fee_ngn: 4500,
        };
      }
      return {
        city,
        estimated_window: "3-5 business days",
        shipping_fee_ngn: 6000,
      };
    },
  },
  {
    name: "create_escalation_ticket",
    description:
      "Create a human support escalation ticket for complex or urgent customer issues.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        order_id: {
          type: Type.STRING,
          description: "Related order ID or N/A",
        },
        reason: { type: Type.STRING, description: "Escalation reason" },
        priority: {
          type: Type.STRING,
          description: "Priority level (low, medium, high)",
        },
      },
      required: ["order_id", "reason"],
    },
    execute: ({ order_id, reason, priority = "high" }) => {
      const store = getStore();
      const ticket = {
        ticket_id: randomHexId("ESC"),
        order_id: String(order_id || "N/A").toUpperCase(),
        reason: String(reason || ""),
        priority: String(priority || "high").toLowerCase(),
        created_at: new Date().toISOString(),
      };
      store.escalationTickets.push(ticket);
      return ticket;
    },
  },
];

export function getAvailableTools() {
  return TOOL_DEFINITIONS.map(({ name, description }) => ({
    name,
    description,
  }));
}

export async function runSupportAgentDetailed(userQuestion) {
  const ai = getClient();
  const toolsUsed = [];
  const functionDeclarations = TOOL_DEFINITIONS.map(
    ({ name, description, parameters }) => ({
      name,
      description,
      parameters,
    })
  );

  const contents = [{ role: "user", parts: [{ text: userQuestion }] }];
  const config = {
    tools: [{ functionDeclarations }],
    systemInstruction:
      "You are a helpful e-commerce support agent. " +
      "Use your tools whenever a customer asks about an order status, " +
      "refund eligibility, delivery estimates, or needs a human escalation ticket.",
    temperature: 0.1,
  };

  let response = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents,
    config,
  });

  let rounds = 0;
  while (response.functionCalls?.length && rounds < 4) {
    rounds += 1;
    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    }

    const responseParts = [];
    for (const call of response.functionCalls) {
      const toolDef = TOOL_DEFINITIONS.find((t) => t.name === call.name);
      let result = { error: `Unknown tool ${call.name}` };
      if (toolDef) {
        if (!toolsUsed.includes(call.name)) toolsUsed.push(call.name);
        result = toolDef.execute(call.args || {});
      }
      responseParts.push({
        functionResponse: {
          name: call.name,
          response: { result },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
    response = await ai.models.generateContent({
      model: GENERATION_MODEL,
      contents,
      config,
    });
  }

  return {
    question: userQuestion,
    answer: response.text || "",
    tools_used: toolsUsed,
  };
}

// ===================== PDF Hybrid RAG (pgvector) =====================
async function getRetrievalEmbedding(text, taskType) {
  const ai = getClient();
  const res = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
    config: {
      outputDimensionality: 768,
      taskType,
    },
  });
  return res.embeddings?.[0]?.values || [];
}

function toPgvector(vec) {
  return "[" + vec.map((x) => Number(x).toFixed(8)).join(",") + "]";
}

function chunkText(text, chunkSize = 500, overlap = 80) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const step = Math.max(1, chunkSize - overlap);
  const chunks = [];
  for (let i = 0; i < cleaned.length; i += step) {
    chunks.push(cleaned.slice(i, i + chunkSize));
  }
  return chunks;
}

export async function listDocuments() {
  const pool = getPgPool();
  const { rows } = await pool.query(
    "SELECT filename, COUNT(*)::int AS chunk_count FROM document_chunks GROUP BY filename ORDER BY filename ASC"
  );
  return rows.map((r) => ({
    filename: r.filename,
    chunk_count: Number(r.chunk_count),
  }));
}

export async function ingestPdf(uint8Array, filename) {
  const pool = getPgPool();
  const { text, totalPages } = await extractText(uint8Array, {
    mergePages: true,
  });
  const fullText = Array.isArray(text) ? text.join("\n") : text || "";
  const chunks = chunkText(fullText);
  if (chunks.length === 0) {
    const err = new Error("No extractable text was found in the uploaded PDF.");
    err.status = 400;
    throw err;
  }

  const embeddings = await Promise.all(
    chunks.map((chunk) => getRetrievalEmbedding(chunk, "RETRIEVAL_DOCUMENT"))
  );

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM document_chunks WHERE filename = $1", [
      filename,
    ]);
    for (let idx = 0; idx < chunks.length; idx++) {
      await client.query(
        "INSERT INTO document_chunks (filename, chunk_index, content, embedding) VALUES ($1, $2, $3, $4::vector)",
        [filename, idx, chunks[idx], toPgvector(embeddings[idx])]
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return {
    filename,
    chunks_stored: chunks.length,
    pages: totalPages || 1,
  };
}

export async function deleteDocument(filename) {
  const pool = getPgPool();
  const res = await pool.query(
    "DELETE FROM document_chunks WHERE filename = $1",
    [filename]
  );
  return { filename, chunks_deleted: res.rowCount || 0 };
}

export async function askPgvectorDocs(question, topK = 5) {
  const pool = getPgPool();
  const qVec = toPgvector(
    await getRetrievalEmbedding(question, "RETRIEVAL_QUERY")
  );
  const keywords = (question.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
    (w) => w.length > 2
  );
  const tsQuery = keywords.length ? keywords.join(" | ") : "document";

  const sql = `
    SELECT filename, chunk_index, content,
           (1 - (embedding <=> $1::vector))
           + CASE WHEN to_tsvector('english', content) @@ to_tsquery('english', $2)
                  THEN 0.20 ELSE 0.0 END AS similarity
    FROM document_chunks
    ORDER BY similarity DESC
    LIMIT $3
  `;
  const { rows } = await pool.query(sql, [qVec, tsQuery, topK]);
  if (rows.length === 0) {
    return {
      question,
      matched_sources: [],
      answer: "No uploaded PDF documents were found in the vector database.",
    };
  }

  const context = rows
    .map((r) => `[${r.filename} #${r.chunk_index}] ${r.content}`)
    .join("\n\n");
  const prompt =
    "Answer ONLY using the provided context. Recognize natural synonyms " +
    "(for example, 'address' may refer to a location/city, email, or website URL if present). " +
    "Never invent details. If truly not found in the context, say: " +
    "I don't have that information in the uploaded documents.\n\n" +
    `Context:\n${context}\n\nQuestion: ${question}`;

  const ai = getClient();
  const res = await ai.models.generateContent({
    model: GENERATION_MODEL,
    contents: prompt,
  });

  return {
    question,
    matched_sources: rows.map((r) => ({
      filename: r.filename,
      chunk_index: Number(r.chunk_index),
      similarity: Number(Number(r.similarity).toFixed(4)),
    })),
    answer: res.text || "",
  };
}

// ===================== Streaming Chat =====================
export async function createChatStream({
  prompt,
  system_instruction,
  temperature = 0.4,
}) {
  const ai = getClient();
  const config = {
    temperature: Number(temperature ?? 0.4),
  };
  if (system_instruction) {
    config.systemInstruction = system_instruction;
  }

  const streamResp = await ai.models.generateContentStream({
    model: GENERATION_MODEL,
    contents: prompt,
    config,
  });

  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of streamResp) {
          if (chunk.text) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ token: chunk.text })}\n\n`)
            );
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (err) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ error: err.message || String(err) })}\n\n`
          )
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } finally {
        controller.close();
      }
    },
  });
}
