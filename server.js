/**
 * session-bridge MCP Server
 * Index toàn bộ Claude Code sessions + Co-work tasks trên máy local
 * Expose qua MCP stdio → dùng được từ cả Code session lẫn Co-work task
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "fs";
import path from "path";
import os from "os";

const CLAUDE_DIR = path.join(os.homedir(), ".claude");
const PROJECTS_DIR = path.join(CLAUDE_DIR, "projects");
const TASKS_DIR = path.join(CLAUDE_DIR, "tasks");
const HANDOFFS_DIR = path.join(CLAUDE_DIR, "session-bridge-handoffs");

// Đảm bảo thư mục handoffs tồn tại
if (!fs.existsSync(HANDOFFS_DIR)) fs.mkdirSync(HANDOFFS_DIR, { recursive: true });

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Đọc JSONL transcript, trả về array messages {role, timestamp, text} */
function readTranscript(jsonlPath, keyword = "", maxMessages = 60) {
  const messages = [];
  try {
    const lines = fs.readFileSync(jsonlPath, "utf8").split("\n");
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        const type = obj.type;
        if (type !== "user" && type !== "assistant") continue;

        const content = obj.message?.content ?? "";
        let text = "";

        if (Array.isArray(content)) {
          const parts = [];
          for (const c of content) {
            if (!c || typeof c !== "object") continue;
            if (c.type === "text") parts.push(c.text ?? "");
            else if (c.type === "tool_result") {
              for (const item of c.content ?? []) {
                if (item?.type === "text") parts.push(`[Tool: ${(item.text ?? "").slice(0, 200)}]`);
              }
            }
          }
          text = parts.join("\n");
        } else {
          text = String(content);
        }

        text = text.trim();
        if (text) messages.push({ role: type, timestamp: obj.timestamp ?? "", text: text.slice(0, 2500) });
      } catch (_) {}
    }
  } catch (_) {}

  if (messages.length <= maxMessages) return messages;

  // Transcript dài: lấy đầu + cuối + keyword matches
  const head = messages.slice(0, 10);
  const tail = messages.slice(-10);
  const mid = keyword
    ? messages.slice(10, -10).filter(m => m.text.toLowerCase().includes(keyword.toLowerCase())).slice(0, 15)
    : [];
  return [...head, ...mid, ...tail];
}

/** Tìm tất cả session JSONL files trong PROJECTS_DIR */
function getAllSessions() {
  const sessions = [];
  if (!fs.existsSync(PROJECTS_DIR)) return sessions;

  for (const projectSlug of fs.readdirSync(PROJECTS_DIR)) {
    const projectPath = path.join(PROJECTS_DIR, projectSlug);
    if (!fs.statSync(projectPath).isDirectory()) continue;

    for (const file of fs.readdirSync(projectPath)) {
      if (!file.endsWith(".jsonl")) continue;
      const sessionId = file.replace(".jsonl", "");
      const filePath = path.join(projectPath, file);
      try {
        const stat = fs.statSync(filePath);
        // Lấy dòng đầu để lấy timestamp + preview
        const firstLines = fs.readFileSync(filePath, "utf8").split("\n").slice(0, 20);
        let title = "";
        let firstTimestamp = "";
        for (const line of firstLines) {
          if (!line.trim()) continue;
          try {
            const obj = JSON.parse(line);
            if (!firstTimestamp && obj.timestamp) firstTimestamp = obj.timestamp;
            if (obj.type === "user" && obj.message?.content) {
              const c = obj.message.content;
              const text = typeof c === "string" ? c : (Array.isArray(c) ? c.find(x => x.type === "text")?.text ?? "" : "");
              title = text.trim().slice(0, 120).replace(/\n/g, " ");
              break;
            }
          } catch (_) {}
        }
        sessions.push({
          sessionId,
          project: projectSlug,
          filePath,
          title: title || "(no title)",
          timestamp: firstTimestamp || stat.mtime.toISOString(),
          sizeKB: Math.round(stat.size / 1024),
        });
      } catch (_) {}
    }
  }

  // Sắp xếp mới nhất trước
  return sessions.sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
}

/** Tìm tất cả Co-work tasks trong TASKS_DIR */
function getAllTasks() {
  const tasks = [];
  if (!fs.existsSync(TASKS_DIR)) return tasks;

  for (const taskGroup of fs.readdirSync(TASKS_DIR)) {
    const groupPath = path.join(TASKS_DIR, taskGroup);
    if (!fs.statSync(groupPath).isDirectory()) continue;

    for (const file of fs.readdirSync(groupPath)) {
      if (!file.endsWith(".json")) continue;
      try {
        const t = JSON.parse(fs.readFileSync(path.join(groupPath, file), "utf8"));
        tasks.push({
          taskId: t.id,
          groupId: taskGroup,
          subject: t.subject ?? "",
          description: (t.description ?? "").slice(0, 500),
          status: t.status ?? "unknown",
        });
      } catch (_) {}
    }
  }

  return tasks.sort((a, b) => Number(a.taskId) - Number(b.taskId));
}

/** Tìm session file theo sessionId */
function findSessionFile(sessionId) {
  if (!fs.existsSync(PROJECTS_DIR)) return null;
  for (const projectSlug of fs.readdirSync(PROJECTS_DIR)) {
    const filePath = path.join(PROJECTS_DIR, projectSlug, `${sessionId}.jsonl`);
    if (fs.existsSync(filePath)) return { filePath, project: projectSlug };
  }
  return null;
}

/** Format context block từ messages */
function formatContextBlock({ title, id, type, timestamp, messages, taskDescription = "" }) {
  const lines = [
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `📎 CONTEXT TỪ ${type}: ${title}`,
    `🗓  Ngày: ${timestamp ? new Date(timestamp).toLocaleString("vi-VN") : "unknown"}  |  ID: ${id}`,
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "",
  ];

  if (taskDescription) {
    lines.push("## 📋 Task Description");
    lines.push(taskDescription);
    lines.push("");
  }

  if (messages.length > 0) {
    lines.push(`## 💬 Conversation (${messages.length} messages)`);
    for (const m of messages) {
      const role = m.role === "user" ? "👤 User" : "🤖 Claude";
      lines.push(`\n**${role}** (${m.timestamp ? new Date(m.timestamp).toLocaleTimeString("vi-VN") : ""})`);
      lines.push(m.text.slice(0, 1500));
    }
  }

  lines.push("", "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  return lines.join("\n");
}

// ─── MCP Server ───────────────────────────────────────────────────────────────

const server = new McpServer({
  name: "session-bridge",
  version: "1.0.0",
  description: "Bridge context giữa Claude Code sessions và Co-work tasks",
});

// ── Tool 1: sb_list ────────────────────────────────────────────────────────
server.tool(
  "sb_list",
  "Liệt kê các Claude Code sessions và/hoặc Co-work tasks gần nhất. Dùng để tìm session/task muốn lấy context.",
  {
    type: z.enum(["session", "task", "all"]).default("all").describe("Loại: 'session', 'task', hoặc 'all'"),
    project: z.string().optional().describe("Filter theo project slug (để trống = tất cả projects)"),
    limit: z.number().default(20).describe("Số lượng kết quả tối đa"),
  },
  async ({ type, project, limit }) => {
    const results = [];

    if (type === "session" || type === "all") {
      let sessions = getAllSessions();
      if (project) sessions = sessions.filter(s => s.project.includes(project));
      sessions.slice(0, limit).forEach(s => {
        results.push({
          kind: "session",
          id: s.sessionId,
          project: s.project,
          title: s.title,
          timestamp: s.timestamp,
          sizeKB: s.sizeKB,
        });
      });
    }

    if (type === "task" || type === "all") {
      const tasks = getAllTasks();
      tasks.slice(0, limit).forEach(t => {
        results.push({
          kind: "task",
          id: t.taskId,
          groupId: t.groupId,
          subject: t.subject,
          status: t.status,
          descriptionPreview: t.description.slice(0, 100),
        });
      });
    }

    const summary = results.map(r => {
      if (r.kind === "session") {
        return `[SESSION] ${r.timestamp?.slice(0, 10) ?? "?"} | ${r.id.slice(0, 8)}... | ${r.sizeKB}KB | ${r.title}`;
      } else {
        return `[TASK-${r.status.toUpperCase()}] #${r.id} | ${r.subject} | ${r.descriptionPreview}`;
      }
    }).join("\n");

    return {
      content: [{ type: "text", text: summary || "Không tìm thấy sessions/tasks nào." }],
    };
  }
);

// ── Tool 2: sb_search ──────────────────────────────────────────────────────
server.tool(
  "sb_search",
  "Tìm kiếm full-text qua tất cả sessions và tasks. Trả về danh sách matches với snippet.",
  {
    query: z.string().describe("Từ khóa tìm kiếm"),
    type: z.enum(["session", "task", "all"]).default("all").describe("Loại nguồn cần tìm"),
    limit: z.number().default(10).describe("Số kết quả tối đa"),
  },
  async ({ query, type, limit }) => {
    const lowerQuery = query.toLowerCase();
    const matches = [];

    // Search trong tasks (nhanh, chỉ đọc JSON nhỏ)
    if (type === "task" || type === "all") {
      for (const t of getAllTasks()) {
        const haystack = `${t.subject} ${t.description}`.toLowerCase();
        if (haystack.includes(lowerQuery)) {
          const idx = haystack.indexOf(lowerQuery);
          const snippet = `${t.subject}: ${t.description}`.slice(Math.max(0, idx - 50), idx + 200);
          matches.push({ kind: "task", id: t.taskId, subject: t.subject, status: t.status, snippet });
          if (matches.filter(m => m.kind === "task").length >= limit) break;
        }
      }
    }

    // Search trong sessions (đọc JSONL — chậm hơn nhưng thorough)
    if (type === "session" || type === "all") {
      for (const s of getAllSessions()) {
        try {
          const content = fs.readFileSync(s.filePath, "utf8");
          if (!content.toLowerCase().includes(lowerQuery)) continue;

          // Tìm snippet
          const lowerContent = content.toLowerCase();
          const idx = lowerContent.indexOf(lowerQuery);
          const raw = content.slice(Math.max(0, idx - 100), idx + 300);
          const snippet = raw.replace(/[^\x20-\x7EÀ-ɏĀ-ſḀ-ỿ]/g, " ").trim();

          matches.push({ kind: "session", id: s.sessionId, project: s.project, title: s.title, timestamp: s.timestamp, snippet });
          if (matches.filter(m => m.kind === "session").length >= limit) break;
        } catch (_) {}
      }
    }

    if (matches.length === 0) {
      return { content: [{ type: "text", text: `Không tìm thấy kết quả nào cho: "${query}"` }] };
    }

    const output = matches.map(m => {
      if (m.kind === "task") {
        return `[TASK #${m.id} | ${m.status}] ${m.subject}\n  → ${m.snippet}\n`;
      } else {
        return `[SESSION | ${m.timestamp?.slice(0, 10)}] ${m.id.slice(0, 8)}... | ${m.title}\n  → ${m.snippet}\n`;
      }
    }).join("\n");

    return { content: [{ type: "text", text: output }] };
  }
);

// ── Tool 3: sb_get_context ─────────────────────────────────────────────────
server.tool(
  "sb_get_context",
  "Đọc full context của 1 session hoặc task theo ID. Trả về structured context block sẵn sàng để handoff.",
  {
    id: z.string().describe("Session ID (UUID) hoặc Task ID (số, ví dụ: '4')"),
    type: z.enum(["session", "task"]).describe("Loại: 'session' hoặc 'task'"),
    keyword: z.string().optional().describe("Keyword để ưu tiên các đoạn liên quan khi transcript dài"),
    group_id: z.string().optional().describe("Task group ID (chỉ cần khi type=task và có nhiều Co-work sessions)"),
  },
  async ({ id, type, keyword, group_id }) => {
    if (type === "session") {
      const found = findSessionFile(id);
      if (!found) {
        return { content: [{ type: "text", text: `❌ Không tìm thấy session: ${id}` }] };
      }
      const messages = readTranscript(found.filePath, keyword);
      const title = messages.find(m => m.role === "user")?.text.slice(0, 100) ?? "(no title)";
      const timestamp = messages[0]?.timestamp ?? "";

      const block = formatContextBlock({
        title,
        id,
        type: "CODE SESSION",
        timestamp,
        messages,
      });
      return { content: [{ type: "text", text: block }] };
    }

    if (type === "task") {
      // Tìm task trong task files
      let taskData = null;
      const taskGroups = fs.existsSync(TASKS_DIR) ? fs.readdirSync(TASKS_DIR) : [];
      const targetGroups = group_id ? [group_id] : taskGroups;

      for (const grp of targetGroups) {
        const taskFile = path.join(TASKS_DIR, grp, `${id}.json`);
        if (fs.existsSync(taskFile)) {
          try {
            taskData = { ...JSON.parse(fs.readFileSync(taskFile, "utf8")), groupId: grp };
            break;
          } catch (_) {}
        }
      }

      if (!taskData) {
        return { content: [{ type: "text", text: `❌ Không tìm thấy task #${id}` }] };
      }

      // Tìm transcript của task (search theo subject)
      let messages = [];
      const sessions = getAllSessions();
      for (const s of sessions) {
        try {
          const content = fs.readFileSync(s.filePath, "utf8");
          if (content.toLowerCase().includes(taskData.subject.toLowerCase())) {
            messages = readTranscript(s.filePath, keyword ?? taskData.subject);
            break;
          }
        } catch (_) {}
      }

      const block = formatContextBlock({
        title: taskData.subject,
        id: `Task #${id}`,
        type: "CO-WORK TASK",
        timestamp: "",
        messages,
        taskDescription: taskData.description ?? "",
      });
      return { content: [{ type: "text", text: block }] };
    }
  }
);

// ── Tool 4: sb_get_multi ───────────────────────────────────────────────────
server.tool(
  "sb_get_multi",
  "Lấy context từ nhiều sessions/tasks cùng lúc và gộp thành 1 handoff block. Ideal cho sprint summary hoặc handoff phức tạp.",
  {
    items: z.array(z.object({
      id: z.string(),
      type: z.enum(["session", "task"]),
      keyword: z.string().optional(),
    })).describe("Danh sách sessions/tasks cần lấy context"),
  },
  async ({ items }) => {
    const blocks = [];

    for (const item of items) {
      if (item.type === "session") {
        const found = findSessionFile(item.id);
        if (!found) { blocks.push(`❌ Session ${item.id}: not found`); continue; }
        const messages = readTranscript(found.filePath, item.keyword, 30);
        const title = messages.find(m => m.role === "user")?.text.slice(0, 100) ?? "(no title)";
        blocks.push(formatContextBlock({ title, id: item.id, type: "CODE SESSION", timestamp: messages[0]?.timestamp ?? "", messages }));
      } else {
        const taskGroups = fs.existsSync(TASKS_DIR) ? fs.readdirSync(TASKS_DIR) : [];
        let taskData = null;
        for (const grp of taskGroups) {
          const taskFile = path.join(TASKS_DIR, grp, `${item.id}.json`);
          if (fs.existsSync(taskFile)) {
            try { taskData = { ...JSON.parse(fs.readFileSync(taskFile, "utf8")), groupId: grp }; break; } catch (_) {}
          }
        }
        if (!taskData) { blocks.push(`❌ Task #${item.id}: not found`); continue; }

        let messages = [];
        for (const s of getAllSessions()) {
          try {
            const content = fs.readFileSync(s.filePath, "utf8");
            if (content.toLowerCase().includes(taskData.subject.toLowerCase())) {
              messages = readTranscript(s.filePath, item.keyword ?? taskData.subject, 30);
              break;
            }
          } catch (_) {}
        }
        blocks.push(formatContextBlock({ title: taskData.subject, id: `Task #${item.id}`, type: "CO-WORK TASK", timestamp: "", messages, taskDescription: taskData.description ?? "" }));
      }
    }

    return { content: [{ type: "text", text: blocks.join("\n\n") }] };
  }
);

// ── Tool 5: sb_save_handoff ────────────────────────────────────────────────
server.tool(
  "sb_save_handoff",
  "Lưu handoff note vào file local để session khác đọc lại sau. Dùng cuối session để checkpoint progress.",
  {
    title: z.string().describe("Tiêu đề handoff, ví dụ: 'BD Report Sprint 2 — checkpoint'"),
    content: z.string().describe("Nội dung handoff: trạng thái, quyết định, việc còn lại, context cần biết"),
    tags: z.array(z.string()).default([]).describe("Tags để tìm lại sau, ví dụ: ['bd-report', 'sprint-2']"),
  },
  async ({ title, content, tags }) => {
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `${ts}_${title.replace(/[^a-zA-Z0-9À-ỹ\s]/g, "").replace(/\s+/g, "_").slice(0, 50)}.md`;
    const filepath = path.join(HANDOFFS_DIR, filename);

    const fileContent = [
      `# ${title}`,
      `**Ngày:** ${new Date().toLocaleString("vi-VN")}`,
      `**Tags:** ${tags.join(", ") || "(none)"}`,
      "",
      "---",
      "",
      content,
    ].join("\n");

    fs.writeFileSync(filepath, fileContent, "utf8");

    return {
      content: [{
        type: "text",
        text: `✅ Đã lưu handoff:\n📁 ${filepath}\n🏷  Tags: ${tags.join(", ") || "(none)"}`,
      }],
    };
  }
);

// ── Tool 6: sb_list_handoffs ───────────────────────────────────────────────
server.tool(
  "sb_list_handoffs",
  "Liệt kê và đọc các handoff notes đã lưu.",
  {
    tag: z.string().optional().describe("Filter theo tag"),
    read_latest: z.boolean().default(false).describe("Đọc nội dung handoff mới nhất"),
  },
  async ({ tag, read_latest }) => {
    if (!fs.existsSync(HANDOFFS_DIR)) {
      return { content: [{ type: "text", text: "Chưa có handoff notes nào." }] };
    }

    let files = fs.readdirSync(HANDOFFS_DIR).filter(f => f.endsWith(".md")).sort().reverse();

    if (tag) {
      files = files.filter(f => {
        try {
          const content = fs.readFileSync(path.join(HANDOFFS_DIR, f), "utf8");
          return content.toLowerCase().includes(tag.toLowerCase());
        } catch (_) { return false; }
      });
    }

    if (files.length === 0) {
      return { content: [{ type: "text", text: `Không tìm thấy handoff${tag ? ` với tag "${tag}"` : ""}.` }] };
    }

    if (read_latest) {
      const content = fs.readFileSync(path.join(HANDOFFS_DIR, files[0]), "utf8");
      return { content: [{ type: "text", text: content }] };
    }

    const list = files.map(f => `📄 ${f}`).join("\n");
    return { content: [{ type: "text", text: `Handoff notes (${files.length}):\n${list}` }] };
  }
);

// ─── Start ─────────────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
