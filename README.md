# TeamLens

TeamLens makes your team's AI coding sessions (Claude Code, Codex) transparent
to the whole team. It replaces routine information-sync communication ("what
are you working on?", "how did you solve that?") with an **information
pyramid** whose reader cost drops at every level: a team now-view you scan in
one glance → AI-generated one-line status cards (with escalated decision flags
for public API changes, new dependencies, schema changes) → the full session
transcript, only when you actually need to drill down. Raw transcripts are
never the primary surface; decisions stay with humans.

## Architecture

```
┌─ member machine ─────────────────────────────┐
│ Claude Code → ~/.claude/projects/**/*.jsonl  │
│ Codex       → ~/.codex/sessions/**/*.jsonl   │
│        ↓ file watching                       │
│ Collector CLI (packages/collector)           │
│   allowlist filter → parse → unified events  │
└──────────┬───────────────────────────────────┘
           ↓ HTTP batch push (token auth)
┌─ server (packages/server) ───────────────────┐
│ Fastify API + sweepers (state machine,       │
│ Haiku summaries) + PostgreSQL + WebSocket    │
└──────────┬───────────────────────────────────┘
           ↓ realtime push
┌─ web (packages/web) ─────────────────────────┐
│ now-view / session drill-down / history      │
└──────────────────────────────────────────────┘
```

## Prerequisites

- Node.js 24+
- pnpm
- PostgreSQL 14+ (local, no Docker required)
- An Anthropic API key **with credits** for the AI summary cards.
  Without a key (or without credits) TeamLens still works: the summary
  worker degrades to a rule-based fallback card (latest user prompt as the
  one-liner, no decision flags).

## Setup

```bash
pnpm install
pnpm -r build

# 1. Databases (idempotent migration)
createdb teamlens
node packages/server/dist/migrate.js
# optional, for the server test suite:
createdb teamlens_test
DATABASE_URL=postgres://localhost/teamlens_test node packages/server/dist/migrate.js

# 2. Add teammates (one row per member; each member puts their own token
#    in their own ~/.teamlens/config.json on their machine)
psql teamlens -c "insert into members (team_id, name, collector_token) values (1, 'alice', 'a-strong-random-token');"

# 3. Collector config
mkdir -p ~/.teamlens
cat > ~/.teamlens/config.json <<'EOF'
{
  "serverUrl": "http://localhost:8004",
  "token": "dev-token-ycy",
  "allowlist": ["/abs/path/to/your/project"]
}
EOF

# 4. Summaries (optional but recommended)
export ANTHROPIC_API_KEY=sk-ant-...
```

**Allowlist semantics / privacy:** only sessions whose working directory is
inside an allowlisted absolute path are reported. Filtering happens on the
member's machine, inside the collector — transcripts of non-allowlisted
(private) projects never leave it.

## Run

Three processes (web on **5175**, server on **8004**):

```bash
node packages/server/dist/index.js      # API + WebSocket + sweepers :8004
node packages/collector/dist/index.js   # tails local transcripts, pushes events
pnpm --filter web dev                   # dashboard on :5175 (proxies /api, /ws)
```

Open http://localhost:5175 — active sessions appear in the now-view within
seconds, get an AI summary card within a minute, turn idle after 5 quiet
minutes, and move to History after 30.

## Project structure

| Package | Purpose |
|---------|---------|
| `packages/shared` | Unified `SessionEvent` schema (zod) shared by all packages |
| `packages/collector` | Local daemon: tails Claude Code / Codex JSONL, allowlist filter, parses to unified events, batches to server |
| `packages/server` | Fastify API, PostgreSQL persistence, session state sweeper, incremental Haiku summary worker, WebSocket broadcast |
| `packages/web` | React + Vite + Tailwind dashboard: now-view, session drill-down, history |

## MVP scope & deferred

MVP: live now-view with summary cards and decision flags, file-overlap
markers, session drill-down with live timeline, history with filters.

Known gaps (accepted for MVP):

- Read endpoints are unauthenticated — deploy on a trusted network only.
- The collector keeps file offsets in memory — a daemon restart can drop
  events written while it was down (by design, MVP).
- Duplicate events are possible when the collector retries a push whose
  response was lost (`TODO(idempotency)` in ingest).

Deferred ([design doc](docs/plans/2026-06-12-teamlens-design.md)):

- **v1.1** — read-only MCP server so each member's agent can query team
  context ("who touched auth.ts recently?").
- **v2** — active conflict notifications; daily digest (written standup
  replacement).
