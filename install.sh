#!/usr/bin/env bash
# session-bridge MCP — One-line installer
# Usage: curl -fsSL https://raw.githubusercontent.com/GinNguyen1406/session-bridge-mcp/main/install.sh | bash

set -e

# ── Colors ────────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; NC='\033[0m'
info()    { echo -e "${BLUE}[session-bridge]${NC} $1"; }
success() { echo -e "${GREEN}[session-bridge]${NC} ✅ $1"; }
warn()    { echo -e "${YELLOW}[session-bridge]${NC} ⚠️  $1"; }
error()   { echo -e "${RED}[session-bridge]${NC} ❌ $1"; exit 1; }

echo ""
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}  session-bridge MCP — Claude Code Cross-Session Context   ${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# ── Check Node.js ─────────────────────────────────────────────────────────────
info "Checking Node.js..."
if ! command -v node &>/dev/null; then
  error "Node.js not found. Install from https://nodejs.org (v18+)"
fi
NODE_VER=$(node -e "process.stdout.write(process.versions.node.split('.')[0])")
if [ "$NODE_VER" -lt 18 ]; then
  error "Node.js v18+ required. Current: v$(node --version). Upgrade at https://nodejs.org"
fi
success "Node.js v$(node --version) OK"

# ── Check Claude Code ─────────────────────────────────────────────────────────
CLAUDE_DIR="$HOME/.claude"
if [ ! -d "$CLAUDE_DIR" ]; then
  error "Claude Code not found (~/.claude missing). Install Claude Code first."
fi
success "Claude Code detected"

# ── Install server ────────────────────────────────────────────────────────────
INSTALL_DIR="$CLAUDE_DIR/session-bridge-mcp"
info "Installing to $INSTALL_DIR..."

if [ -d "$INSTALL_DIR" ]; then
  warn "Existing installation found — updating..."
  cd "$INSTALL_DIR"
  if [ -d ".git" ]; then
    git pull --quiet origin main 2>/dev/null || true
  else
    # Download fresh if not a git repo
    cd /tmp
    rm -rf session-bridge-mcp-tmp
    git clone --quiet https://github.com/GinNguyen1406/session-bridge-mcp.git session-bridge-mcp-tmp
    cp session-bridge-mcp-tmp/server.js "$INSTALL_DIR/server.js"
    cp session-bridge-mcp-tmp/package.json "$INSTALL_DIR/package.json"
    rm -rf session-bridge-mcp-tmp
    cd "$INSTALL_DIR"
  fi
else
  git clone --quiet https://github.com/GinNguyen1406/session-bridge-mcp.git "$INSTALL_DIR"
  cd "$INSTALL_DIR"
fi

info "Installing npm dependencies..."
npm install --silent
success "Server installed"

# ── Register MCP server ───────────────────────────────────────────────────────
MCP_JSON="$HOME/.mcp.json"
info "Configuring ~/.mcp.json..."

SERVER_ENTRY=$(cat <<EOF
{
  "command": "node",
  "args": ["$INSTALL_DIR/server.js"],
  "env": {}
}
EOF
)

if [ -f "$MCP_JSON" ]; then
  # Add/update session-bridge entry, preserve existing servers
  node -e "
    const fs = require('fs');
    const cfg = JSON.parse(fs.readFileSync('$MCP_JSON', 'utf8'));
    if (!cfg.mcpServers) cfg.mcpServers = {};
    cfg.mcpServers['session-bridge'] = $SERVER_ENTRY;
    fs.writeFileSync('$MCP_JSON', JSON.stringify(cfg, null, 2));
    console.log('Updated');
  "
else
  cat > "$MCP_JSON" <<EOF
{
  "mcpServers": {
    "session-bridge": $SERVER_ENTRY
  }
}
EOF
fi
success "~/.mcp.json configured"

# ── Approve in settings.json ──────────────────────────────────────────────────
SETTINGS_JSON="$CLAUDE_DIR/settings.json"
info "Approving MCP server in settings.json..."

if [ -f "$SETTINGS_JSON" ]; then
  node -e "
    const fs = require('fs');
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync('$SETTINGS_JSON', 'utf8')); }
    catch(e) { cfg = {}; }
    if (!cfg.enabledMcpjsonServers) cfg.enabledMcpjsonServers = [];
    if (!cfg.enabledMcpjsonServers.includes('session-bridge')) {
      cfg.enabledMcpjsonServers.push('session-bridge');
    }
    fs.writeFileSync('$SETTINGS_JSON', JSON.stringify(cfg, null, 2));
    console.log('Updated');
  "
else
  cat > "$SETTINGS_JSON" <<EOF
{
  "enabledMcpjsonServers": ["session-bridge"]
}
EOF
fi
success "settings.json updated"

# ── Install skill (optional) ──────────────────────────────────────────────────
SKILLS_DIR="$CLAUDE_DIR/skills/session-bridge"
info "Installing /session-bridge skill..."
mkdir -p "$SKILLS_DIR"
cp "$INSTALL_DIR/SKILL.md" "$SKILLS_DIR/SKILL.md" 2>/dev/null || true
success "Skill installed at ~/.claude/skills/session-bridge/"

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${GREEN}  ✅ session-bridge installed successfully!                ${NC}"
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo "  Next step: Restart Claude Code"
echo ""
echo "  MCP tools (dùng từ Code hoặc Co-work):"
echo "    mcp__session-bridge__sb_search    — tìm kiếm sessions/tasks"
echo "    mcp__session-bridge__sb_list      — liệt kê sessions/tasks"
echo "    mcp__session-bridge__sb_get_context — đọc full context"
echo "    mcp__session-bridge__sb_save_handoff — lưu handoff note"
echo ""
echo "  Skill (gọi từ Claude Code):"
echo "    /session-bridge"
echo ""
echo "  Repo: https://github.com/GinNguyen1406/session-bridge-mcp"
echo ""
