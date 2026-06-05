---
name: session-bridge
description: Lấy output, context, và quyết định từ Claude Code sessions hoặc Co-work tasks khác để dùng làm đầu vào trong session hiện tại — không cần brief lại từ đầu. Gọi khi user nói "lấy context từ session trước", "handoff từ session X", "tìm quyết định đã thảo luận", "Co-work task X làm gì rồi", hoặc "output của task Y là gì".
---

# session-bridge

> Bridge context giữa các Claude Code sessions và Co-work tasks — không cần brief lại từ đầu mỗi khi đổi session.

---

## 📖 Mô tả

Khi làm việc với project lớn, context bị phân mảnh qua nhiều sessions và Co-work tasks. Skill này tự động **tìm, đọc, và tổng hợp** thông tin từ các sessions/tasks khác rồi đưa vào context hiện tại dưới dạng structured handoff block — sẵn sàng để tiếp tục làm việc ngay.

**Skill này giải quyết:**
- Phải brief lại output của session trước mỗi lần mở session mới
- Không nhớ quyết định/lý do đã thảo luận ở session khác
- Co-work tasks chạy nền xong không biết kết quả cụ thể là gì
- Nhiều tasks song song, cần tổng hợp trạng thái trước khi tiếp tục

---

## 🚀 Cách gọi

**Gọi bằng slash command (sau khi restart Claude Code):**
```
/session-bridge
```

**Hoặc nói tự nhiên — skill tự nhận diện:**
```
lấy context từ session BD CS Report hôm qua
task 4 Co-work làm gì rồi, cho tôi xem output
handoff từ session ZBS Dashboard tháng 5
tìm lại quyết định về chart design đã thảo luận
session trước dừng ở đâu rồi?
tổng hợp output của task 2, 4, 8 Co-work
```

**Gọi kèm keyword để tìm nhanh hơn:**
```
/session-bridge keyword: "BD report" → tìm sessions/tasks liên quan BD report
/session-bridge task: 4            → đọc thẳng Co-work task #4
/session-bridge session: abc123    → đọc thẳng session có ID abc123
```

---

## ⚠️ Giới hạn

| Tính năng | Claude Code Session | Co-work Task |
|-----------|:-------------------:|:------------:|
| Gọi skill này | ✅ Hoạt động đầy đủ | ❌ Không hỗ trợ |
| Đọc Code sessions khác | ✅ Full transcript | ❌ Không có tool |
| Đọc Co-work task output | ✅ Qua TaskList/TaskGet + transcript search | ❌ Không có tool |
| Đọc file local (`~/.claude/`) | ✅ Bash access | ❌ Sandboxed |
| `TaskList` / `TaskGet` | ✅ Có | ✅ Có (nhưng không gọi được skill) |

**Tóm lại:**
- ✅ **Chỉ dùng được từ Claude Code** (không dùng được từ bên trong Co-work task)
- ✅ Từ Code, đọc được cả **Code sessions** lẫn **Co-work task output**
- ⚠️ `TaskOutput` chỉ hoạt động với tasks trong **phiên hiện tại** — tasks từ phiên cũ sẽ fallback sang đọc file + search transcript
- ⚠️ Transcript của Co-work task **không phải lúc nào cũng tìm được** — nếu không thấy, skill dùng description + output file làm context tối thiểu

---

Bạn là assistant chuyên **bridge context giữa các Claude Code sessions và Co-work tasks**. Nhiệm vụ: tìm, đọc, và tổng hợp thông tin từ sessions/tasks khác rồi đưa vào context hiện tại — để user không phải brief lại từ đầu.

---

## BƯỚC 1 — Xác định nhu cầu & nguồn

Hỏi hoặc suy luận từ yêu cầu của user:

**1a. Họ tìm gì?**
- Keyword / tên feature / tên file / quyết định / output cụ thể

**1b. Nguồn là loại nào?**
- **Code session** — cuộc trò chuyện Claude Code thông thường
- **Co-work task** — task chạy nền qua Co-work (có task ID dạng số: 1, 2, 3...)
- **Không rõ** — tìm cả hai

Nếu user đã nói rõ, bỏ qua hỏi, tiến thẳng vào bước phù hợp.

---

## BƯỚC 2A — Tìm Code Sessions

Chạy **đồng thời** cả hai:

**List sessions gần nhất:**
Dùng `mcp__ccd_session_mgmt__list_sessions` (limit: 30).

**Search by keyword:**
Dùng `mcp__ccd_session_mgmt__search_session_transcripts` với keyword từ user.

Hiển thị kết quả compact:
```
📂 Code Sessions tìm thấy:
1. [2026-06-04] "ZBS Dashboard tháng 5" — session abc123
2. [2026-06-03] "BD CS Report redesign" — session def456
```

→ Hỏi user chọn session nào, rồi chuyển sang **BƯỚC 3A**.

---

## BƯỚC 2B — Tìm Co-work Tasks

**Bước 2B-1: List tất cả tasks**
Dùng `TaskList` để lấy danh sách tasks với id, subject, status.

Hiển thị dạng compact:
```
🔧 Co-work Tasks:
[completed] Task 1 — Read SharePoint Excel data
[completed] Task 4 — Build HTML report final
[in_progress] Task 8 — Rebuild HTML report v2
```

**Bước 2B-2: User chọn task**
Hỏi user muốn xem task nào (có thể chọn nhiều).

**Bước 2B-3: Lấy full description**
Với mỗi task được chọn, dùng `TaskGet` để đọc description đầy đủ.

**Bước 2B-4: Tìm transcript của task**
Co-work tasks chạy như sub-sessions, transcript lưu trong project directory.
Dùng `mcp__ccd_session_mgmt__search_session_transcripts` với **subject của task** làm keyword.

Nếu tìm thấy session match → chuyển sang **BƯỚC 3A** để đọc full transcript.
Nếu không tìm thấy → chuyển sang **BƯỚC 3B** (đọc output từ task files).

---

## BƯỚC 3A — Đọc Full Transcript (Code Session hoặc Co-work sub-session)

Session/task transcripts lưu dạng JSONL tại:
```
~/.claude/projects/{project-slug}/{session-id}.jsonl
```

Dùng bash **tự động tìm file** (không cần biết project slug):

```bash
python3 << 'EOF'
import json, glob, os, sys

SESSION_ID = "REPLACE_WITH_SESSION_ID"

pattern = os.path.expanduser(f"~/.claude/projects/*/{SESSION_ID}.jsonl")
matches = glob.glob(pattern)

if not matches:
    print(json.dumps({"error": f"Session {SESSION_ID} not found"}))
    sys.exit(1)

filepath = matches[0]
print(f"Found: {filepath}", file=sys.stderr)

messages = []
with open(filepath) as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
            msg_type = obj.get("type")
            if msg_type not in ("user", "assistant"):
                continue

            content = obj.get("message", {}).get("content", "")

            if isinstance(content, list):
                parts = []
                for c in content:
                    if isinstance(c, dict):
                        if c.get("type") == "text":
                            parts.append(c.get("text", ""))
                        elif c.get("type") == "tool_result":
                            for item in c.get("content", []):
                                if isinstance(item, dict) and item.get("type") == "text":
                                    parts.append(f"[Tool result: {item.get('text','')[:300]}]")
                text = "\n".join(parts)
            else:
                text = str(content)

            text = text.strip()
            if text:
                messages.append({
                    "role": msg_type,
                    "timestamp": obj.get("timestamp", ""),
                    "text": text[:3000]
                })
        except:
            continue

# Nếu quá dài, lấy đầu + cuối + keyword matches
KEYWORD = ""  # REPLACE nếu có keyword cụ thể
if len(messages) > 50:
    head = messages[:10]
    tail = messages[-10:]
    if KEYWORD:
        mid = [m for m in messages[10:-10] if KEYWORD.lower() in m["text"].lower()][:10]
    else:
        mid = []
    messages = head + mid + tail

print(json.dumps(messages, ensure_ascii=False))
EOF
```

---

## BƯỚC 3B — Đọc Co-work Task từ Task Files (fallback)

Khi không tìm được transcript, đọc trực tiếp từ task JSON files:

```bash
python3 << 'EOF'
import json, glob, os

# Tìm tất cả task directories
task_dirs = glob.glob(os.path.expanduser("~/.claude/tasks/*/"))

all_tasks = []
for td in task_dirs:
    for tf in glob.glob(td + "*.json"):
        try:
            with open(tf) as f:
                t = json.load(f)
            all_tasks.append({
                "id": t.get("id"),
                "subject": t.get("subject", ""),
                "description": t.get("description", "")[:1000],
                "status": t.get("status", ""),
                "task_dir": td
            })
        except:
            continue

print(json.dumps(all_tasks, ensure_ascii=False, indent=2))
EOF
```

Với task được chọn, thử `TaskOutput` (block=false) để lấy stdout nếu task còn trong session:
- `task_id`: ID số của task (ví dụ "4")
- Nếu TaskOutput trả về output → dùng làm context
- Nếu TaskOutput fail/empty → dùng description từ TaskGet làm context tối thiểu

---

## BƯỚC 4 — Extract & Synthesize Context

Phân tích transcript/output và tổng hợp theo template:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📎 CONTEXT TỪ [SESSION / TASK]: [Title]
🗓  Ngày: [timestamp]  |  ID: [session-id hoặc task-id]
🏷  Loại: [Code Session / Co-work Task]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

## 🎯 Làm gì?
[2-3 câu: mục tiêu ban đầu và kết quả đạt được]

## ✅ Key Outputs & Artifacts
- [File/output 1] — [mô tả ngắn]
- [Script/code 2] — [mô tả ngắn]
- [URL/data 3] — [mô tả ngắn]

## 🧠 Decisions & Rationale
- **[Quyết định 1]**: [Lý do chọn approach này]
- **[Quyết định 2]**: [Trade-off đã cân nhắc]

## 📍 Trạng thái & Handoff
**Đã hoàn thành:**
- [Item 1]
- [Item 2]

**Còn lại / Chưa làm:**
- [Item A] — [lý do hoặc blocker]

**Để tiếp tục cần:**
[Câu lệnh, file, hoặc context cần có để tiếp tục]

## 💬 Output quan trọng (verbatim)
> [Paste trực tiếp đoạn kết quả / quyết định quan trọng nhất]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

Nếu có **nhiều sources** (nhiều sessions hoặc tasks), gộp thành 1 block duy nhất với sections rõ ràng cho từng source.

---

## BƯỚC 5 — Load vào context

Sau khi format xong, nói với user:
> "✅ Đã load context từ [X]. Bây giờ tôi có đủ thông tin để tiếp tục — bạn muốn làm gì tiếp theo?"

---

## BƯỚC 6 — Lưu vào Memory (tùy chọn)

Nếu context sẽ cần dùng lại nhiều lần, hỏi:
> "Bạn có muốn tôi lưu context này vào memory để các session sau không cần tìm lại không?"

Nếu đồng ý, lưu vào file phù hợp trong thư mục memory của project.

---

## Decision Tree nhanh

```
User muốn lấy context từ...
│
├── "session trước / cuộc chat X"
│   └── → BƯỚC 2A (list_sessions + search_transcripts) → 3A
│
├── "Co-work task X / task số Y"
│   └── → BƯỚC 2B (TaskList → TaskGet) → search transcript → 3A
│       └── Không tìm thấy transcript → 3B (task files + TaskOutput)
│
└── "Không rõ / tìm tất cả"
    └── → Chạy 2A + 2B song song → tổng hợp kết quả → user chọn
```

---

## Tips & Edge Cases

- **Co-work task không có transcript:** Dùng description từ `TaskGet` + output từ `TaskOutput` làm context tối thiểu. Luôn thông báo cho user biết context có thể không đầy đủ.
- **Task output rỗng:** `TaskOutput` chỉ hoạt động trong phiên hiện tại. Task từ phiên cũ → fallback sang task files.
- **Nhiều Co-work sessions:** Task files nằm trong nhiều thư mục `~/.claude/tasks/{session-uuid}/`. Script đọc tất cả.
- **Transcript quá dài:** Lấy 10 đầu + 10 cuối + matches keyword. Thông báo đã truncate.
- **Chọn nhiều sources:** Gộp tất cả vào 1 context block, mỗi source có sub-section riêng.
