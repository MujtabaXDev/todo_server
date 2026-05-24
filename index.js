require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const OpenAI = require("openai");

// ══════════════════════════════════════════════════════════════
// 1. EXPRESS SETUP
// ══════════════════════════════════════════════════════════════

const app = express();
app.use(cors());
app.use(express.json());

// ══════════════════════════════════════════════════════════════
// 2. DATABASE CONNECTION
// ══════════════════════════════════════════════════════════════

mongoose
  .connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/TODO")
  .then(() => console.log("✅  MongoDB connected"))
  .catch((err) => {
    console.error("❌  MongoDB connection failed:", err.message);
    process.exit(1);
  });

// ══════════════════════════════════════════════════════════════
// 3. TODO MODEL
// ══════════════════════════════════════════════════════════════

const todoSchema = new mongoose.Schema(
  {
    task: { type: String, required: true, trim: true },
    done: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const Todo = mongoose.model("Todo", todoSchema);

// ══════════════════════════════════════════════════════════════
// 4. TODO ROUTES  (standard REST CRUD)
// ══════════════════════════════════════════════════════════════

// GET all todos
app.get("/api/todos", async (req, res) => {
  try {
    const todos = await Todo.find().sort({ createdAt: -1 });
    res.json({ success: true, data: todos });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST create todo
app.post("/api/todos", async (req, res) => {
  try {
    const { task } = req.body;
    if (!task?.trim())
      return res
        .status(400)
        .json({ success: false, message: "Task is required" });

    const todo = await Todo.create({ task: task.trim() });
    res.status(201).json({ success: true, data: todo });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT mark todo as done
app.put("/api/todos/:id/complete", async (req, res) => {
  try {
    const todo = await Todo.findByIdAndUpdate(
      req.params.id,
      { done: true },
      { new: true },
    );
    if (!todo)
      return res
        .status(404)
        .json({ success: false, message: "Todo not found" });
    res.json({ success: true, data: todo });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT update todo text
app.put("/api/todos/:id", async (req, res) => {
  try {
    const { task } = req.body;
    if (!task?.trim())
      return res
        .status(400)
        .json({ success: false, message: "Task is required" });

    const todo = await Todo.findByIdAndUpdate(
      req.params.id,
      { task: task.trim() },
      { new: true },
    );
    if (!todo)
      return res
        .status(404)
        .json({ success: false, message: "Todo not found" });
    res.json({ success: true, data: todo });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE todo
app.delete("/api/todos/:id", async (req, res) => {
  try {
    const todo = await Todo.findByIdAndDelete(req.params.id);
    if (!todo)
      return res
        .status(404)
        .json({ success: false, message: "Todo not found" });
    res.json({ success: true, message: "Todo deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// 5. AI AGENT SETUP
// ══════════════════════════════════════════════════════════════

const client = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1",
});

const SYSTEM_PROMPT = `
You are an intelligent AI To-Do Assistant.
Always reply in VALID JSON only. No markdown, no text outside JSON.

Every response must have exactly two keys: "type" and "text".

─── ACTION (when you need to do something in the database) ───────────────
Create:   { "type": "action", "text": { "operation": "create", "task": "<text>" } }
List:     { "type": "action", "text": { "operation": "list" } }
Update:   { "type": "action", "text": { "operation": "update", "id": "<id>", "task": "<new text>" } }
Delete:   { "type": "action", "text": { "operation": "delete", "id": "<id>" } }
Complete: { "type": "action", "text": { "operation": "complete", "id": "<id>" } }

─── OUTPUT (your final reply to the user) ───────────────────────────────
{ "type": "output", "text": "<friendly message>" }

─── RULES ───────────────────────────────────────────────────────────────
- Always return "action" first, then after seeing the result return "output".
- If user wants update/delete but gave no id, do "list" first to find it.
- For unrelated questions: { "type": "output", "text": "I can only help with your to-do list." }
`.trim();

// ── Execute the action the AI requested ──────────────────────────────────────
const executeAction = async (operation, payload) => {
  switch (operation) {
    case "create": {
      const todo = await Todo.create({ task: payload.task });
      return { success: true, message: "Task created", data: todo };
    }
    case "list": {
      const todos = await Todo.find().sort({ createdAt: -1 });
      return { success: true, data: todos };
    }
    case "update": {
      const todo = await Todo.findByIdAndUpdate(
        payload.id,
        { task: payload.task },
        { new: true },
      );
      if (!todo) return { success: false, message: "Task not found" };
      return { success: true, message: "Task updated", data: todo };
    }
    case "delete": {
      const todo = await Todo.findByIdAndDelete(payload.id);
      if (!todo) return { success: false, message: "Task not found" };
      return { success: true, message: "Task deleted" };
    }
    case "complete": {
      const todo = await Todo.findByIdAndUpdate(
        payload.id,
        { done: true },
        { new: true },
      );
      if (!todo) return { success: false, message: "Task not found" };
      return { success: true, message: "Task marked as done", data: todo };
    }
    default:
      return { success: false, message: `Unknown operation: ${operation}` };
  }
};

// ── Agent loop: keeps running until AI gives "output" or hits safety limit ────
const MAX_ITERATIONS = 6;

const runAgent = async (userMessage, sessionHistory = []) => {
  // Build full message list: system prompt + past conversation + new message
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...sessionHistory,
    { role: "user", content: userMessage },
  ];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    // Call the AI model
    const response = await client.chat.completions.create({
      model: process.env.AI_MODEL || "openai/gpt-4o",
      messages,
      temperature: 0.3, // lower = more consistent JSON output
      max_tokens: 1024,
    });

    const raw = response.choices[0].message.content.trim();
    messages.push({ role: "assistant", content: raw });

    // Safely parse the JSON the AI returned
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // AI returned non-JSON — return it as plain text
      return { reply: raw, updatedHistory: messages };
    }

    // AI is done — return its final message to the user
    if (parsed.type === "output") {
      return { reply: parsed.text, updatedHistory: messages };
    }

    // AI wants to perform a database action
    if (parsed.type === "action") {
      const { operation, ...payload } = parsed.text;
      console.log(`[Agent] Executing: ${operation}`, payload);

      const result = await executeAction(operation, payload);
      console.log(`[Agent] Result:`, result);

      // Inject the DB result back into the conversation so AI can see it
      messages.push({
        role: "assistant",
        content: JSON.stringify({ type: "response", text: result }),
      });

      continue; // loop again → AI will now produce "output"
    }

    break; // unexpected shape — stop
  }

  return {
    reply: "Something went wrong. Please try again.",
    updatedHistory: messages,
  };
};

// ══════════════════════════════════════════════════════════════
// 6. AI CHAT ROUTE
// ══════════════════════════════════════════════════════════════

/*
  POST /api/ai/chat
  Body: { "message": "add buy milk", "history": [] }

  The frontend passes back `history` on every request
  so the AI remembers the full conversation.
*/
app.post("/api/ai/chat", async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message?.trim())
      return res
        .status(400)
        .json({ success: false, message: "Message is required" });

    const { reply, updatedHistory } = await runAgent(message.trim(), history);

    res.json({ success: true, reply, history: updatedHistory });
  } catch (err) {
    console.error("AI Error:", err.message);
    res.status(500).json({ success: false, message: "AI agent error" });
  }
});

// ══════════════════════════════════════════════════════════════
// 7. START SERVER
// ══════════════════════════════════════════════════════════════

const PORT = process.env.PORT || 5000;
app.listen(PORT, () =>
  console.log(`🚀  Server running on http://localhost:${PORT}`),
);
