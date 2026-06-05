# session-bridge MCP

> Bridge context giữa các Claude Code sessions và Co-work tasks — không cần brief lại từ đầu mỗi khi đổi session.

## Install (1 lệnh)

```bash
curl -fsSL https://raw.githubusercontent.com/GinNguyen1406/session-bridge-mcp/main/install.sh | bash
```

Sau khi cài: **Restart Claude Code** là dùng được ngay.

**Yêu cầu:** Node.js v18+, Claude Code (Claude Desktop hoặc CLI)

---

## Vấn đề giải quyết

Khi làm project lớn với nhiều sessions:
- ❌ Mỗi lần đổi session phải brief lại context từ đầu
- ❌ Không nhớ quyết định/lý do đã thảo luận ở session khác
- ❌ Co-work tasks chạy nền xong không biết kết quả cụ thể là gì
- ❌ Không lấy được output từ Co-work task sang Code session và ngược lại

session-bridge giải quyết bằng cách **index toàn bộ sessions + tasks** và expose qua MCP tools — dùng được từ **cả Code session lẫn Co-work task**, kể cả cross-project.

---

## MCP Tools

| Tool | Mô tả |
|------|-------|
| `sb_list` | Liệt kê sessions/tasks gần nhất |
| `sb_search` | Full-text search qua tất cả sessions và tasks |
| `sb_get_context` | Đọc full context của 1 session hoặc task |
| `sb_get_multi` | Gộp context từ nhiều sessions/tasks cùng lúc |
| `sb_save_handoff` | Lưu handoff note để session khác đọc |
| `sb_list_handoffs` | Xem lại handoff notes đã lưu |

### Ví dụ dùng

```
# Tìm sessions liên quan "BD report"
mcp__session-bridge__sb_search(query="BD report")

# Đọc context của session cụ thể
mcp__session-bridge__sb_get_context(id="abc123", type="session")

# Đọc output Co-work task #4
mcp__session-bridge__sb_get_context(id="4", type="task")

# Gộp context 3 tasks cùng lúc
mcp__session-bridge__sb_get_multi(items=[
  {id: "2", type: "task"},
  {id: "4", type: "task"},
  {id: "8", type: "task"}
])

# Lưu handoff cuối session
mcp__session-bridge__sb_save_handoff(
  title="BD Report Sprint 2 checkpoint",
  content="...",
  tags=["bd-report", "sprint-2"]
)
```

---

## Skill `/session-bridge`

Ngoài MCP tools, có kèm skill hướng dẫn sử dụng với workflow từng bước:

```
/session-bridge
```

Hoặc nói tự nhiên:
```
lấy context từ session BD CS Report hôm qua
task 4 Co-work làm gì rồi?
tổng hợp output của task 2, 4, 8
```

---

## Cross-session matrix

| Từ → Đến | Code Session | Co-work Task |
|-----------|:---:|:---:|
| **Code Session** | ✅ | ✅ |
| **Co-work Task** | ✅ | ✅ |

MCP tools hoạt động từ **cả hai loại** session và đọc được context của **bất kỳ project nào** trên máy.

---

## Cách hoạt động

```
~/.claude/projects/**/*.jsonl   ← Claude Code session transcripts
~/.claude/tasks/**/*.json       ← Co-work task metadata
          ↕ index & search
  session-bridge MCP Server (localhost stdio)
          ↕ tools
  Code Sessions  ←→  Co-work Tasks  (bất kỳ project)
```

Handoff notes lưu tại: `~/.claude/session-bridge-handoffs/`

---

## Uninstall

```bash
rm -rf ~/.claude/session-bridge-mcp
rm -rf ~/.claude/skills/session-bridge

# Xóa khỏi ~/.mcp.json (bỏ "session-bridge" entry)
# Xóa "session-bridge" khỏi enabledMcpjsonServers trong ~/.claude/settings.json
```

---

## License

MIT
