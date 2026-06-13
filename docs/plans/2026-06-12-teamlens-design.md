# TeamLens — Design Document

Date: 2026-06-12
Status: Validated through brainstorming, ready for implementation planning

## Goal

Make team members' AI coding sessions (Claude Code, Codex) transparent to the
team, in order to **raise collaboration efficiency and lower communication
cost**. The platform replaces routine information-sync communication
("what are you working on?", "how did you solve that?") with automatic,
high-fidelity, zero-interruption information flow.

## Product Principles

1. **Information pyramid.** Reader cost decreases at every level:
   team now-view (one glance) → AI-generated status cards (one line) →
   full session transcript (drill-down only when needed). Raw transcripts
   are never the primary surface — a firehose raises communication cost.
2. **Agents replace info-sync communication; decisions stay human.**
   ~70-80% of team communication is information transfer and can be fully
   mediated by the platform. Consensus/commitment communication (design
   choices, priorities, disagreements) must stay between humans. The
   platform's job there is to *prepare* the decision (surface decision
   points, gather context), not to make it.
3. **Decision points get escalated, not buried.** When a session contains a
   decision that affects others (public API change, new dependency, schema
   change), the summary pipeline flags it and the UI highlights it for
   human confirmation.
4. **Privacy by project allowlist.** Only sessions under explicitly
   allowlisted project directories are reported. Filtering happens on the
   member's machine — private project data never leaves it.

## Scope Decisions

- **Deployment**: self-use first, productize later. All tables carry
  `team_id` from day one; collector is a configurable CLI (server URL +
  token), so another team could deploy it. No billing, no signup in MVP.
- **Conflict alerting**: MVP only shows a passive overlap marker on the
  now-view when two active sessions touch the same files (a set
  intersection — data is already there). Active notifications deferred to
  v2, gated on observed real-world frequency.
- **Agent-to-agent**: v1.1 adds a **read-only MCP server** so each member's
  agent can query team context ("who touched auth.ts recently?"). True
  agent-to-agent messaging (dispatching tasks to someone else's agent) is
  deferred indefinitely — accountability and runaway-loop problems are
  structural, and most cases reduce to notifying the human.
- **Search**: history page has member/project filters only. Full-text /
  semantic search is a knowledge-base feature, out of scope.
- **Read auth**: Read endpoints are unauthenticated in MVP; deployment
  assumes a trusted network. Read auth ships with productization (and
  applies to the v1.1 MCP server).

## Architecture

TypeScript monorepo, three packages:

```
┌─ member machine ─────────────────────────────┐
│ Claude Code → ~/.claude/projects/**/*.jsonl  │
│ Codex       → ~/.codex/sessions/**/*.jsonl   │
│        ↓ file watching (fsnotify)            │
│ Collector CLI                                │
│   allowlist filter → parse → unified events  │
└──────────┬───────────────────────────────────┘
           ↓ HTTPS batch push (token auth)
┌─ server ─────────────────────────────────────┐
│ API server (Fastify) + background worker     │
│ PostgreSQL                                   │
│ WebSocket broadcast                          │
└──────────┬───────────────────────────────────┘
           ↓ realtime push
┌─ web (React + Vite + Tailwind) ──────────────┐
│ now-view / session drill-down / history      │
└──────────────────────────────────────────────┘
```

**Capture approach** (chosen over hooks and OpenTelemetry): a local daemon
tails the transcript JSONL files both tools already write in real time.
One mechanism covers both tools, captures full content, and keeps
allowlist filtering local. Hooks don't cover Codex and lack full content;
OTel has no conversation content at all.

**Key abstraction**: the unified `SessionEvent` format. Tool-specific JSONL
parsing stops at the collector; server and frontend are tool-agnostic.
Adding Gemini CLI / Cursor later = one new parser in the collector.

## Data Model

PostgreSQL, five tables, all with `team_id`:

| Table | Fields |
|-------|--------|
| `teams` | id, name (reserved for productization) |
| `members` | id, team_id, name, collector_token |
| `sessions` | id, team_id, member_id, tool (`claude_code`\|`codex`), project_path, git_branch, status (`active`\|`idle`\|`ended`), started_at, last_activity_at |
| `events` | id (bigserial), session_id, ts, type (`user_prompt`\|`assistant_msg`\|`tool_use`\|`tool_result`), content (jsonb, unified schema), files_touched (text[]) |
| `summaries` | session_id (1:1), one_liner, current_task, status_emoji, files_touched_agg (text[]), decision_flags (jsonb), updated_at |

- `events.content` uses the unified schema (role + text + tool name +
  trimmed args).
- `files_touched` is extracted at write time from Edit/Write-class tool
  calls, so the overlap marker is a single SQL set-intersection over
  active sessions.
- Session state machine: new events → `active`; 5 min quiet → `idle`;
  end signal or 30 min quiet → `ended`. Now-view shows active + idle.
- `summaries` stores only the latest card (no history — YAGNI).
- `events` will later gain a `source` field to distinguish human sessions
  from agent MCP queries (reserved for v1.1+).
- As-built deltas: `sessions.git_repo` was dropped (the UI derives the repo
  name from the `project_path` basename); `events.seq` was replaced by the
  bigserial `id`, which doubles as the pagination cursor and the summary
  worker's sweep cursor. The History UI currently exposes only the project
  filter (the member filter exists in the API; UI deferred).

## Summary Pipeline

- Background worker in the API process (no message queue — YAGNI).
- Event-driven + debounce: new events mark the session dirty; worker
  sweeps dirty sessions every 60s. Card staleness ≤ 1 min; quiet
  sessions cost nothing.
- **Incremental summarization**: input = previous summary + events since
  last run (never the full transcript). Events are trimmed first: tool
  calls keep name + file paths + arg digest; assistant text truncated to
  ~500 chars.
- Model: Haiku (cheap, fast, sufficient for compression). Rough cost:
  ~2k tokens in / 200 out per active session per minute — a few
  dollars/day for a 5-person team at full intensity.
- Output is a strictly constrained JSON schema:

```json
{
  "one_liner": "Adding a concurrency lock to tennis-app signup flow",
  "current_task": "...",
  "status_emoji": "🔧",
  "decision_flags": [
    {"type": "public_api_change", "detail": "changed /api/signup response shape"}
  ]
}
```

- `decision_flags.type` is a closed enum: `public_api_change`,
  `new_dependency`, `schema_change`, `convention_change`.
- **Safety**: transcript content is untrusted input to the summarizer —
  the prompt explicitly frames it as data-to-summarize, and the schema
  constrains output (prompt-injection mitigation). On summarizer failure,
  degrade to a rule-based card (truncated last user prompt + file list)
  so the now-view always renders.

## Frontend

Three pages, one shared WebSocket subscription:

1. **Team now-view (home)** — status-card wall grouped by member. Card:
   status emoji, member · repo · branch, one-liner, files touched,
   decision-flag highlight (yellow), overlap marker, activity freshness.
   Cards update live; click → drill-down.
2. **Session drill-down** — full conversation timeline (prompts, replies,
   collapsed tool calls). Live-appends if the session is active (this is
   the "live stream", demoted from homepage to drill-down). Current
   summary card pinned on top.
3. **History** — ended sessions, reverse-chronological, member/project
   filters only.

Ports (per port registry convention): frontend **5175**, backend **8004**.

## MVP Milestones

1. Collector: parse Claude Code JSONL + batch push (single-user pipeline
   first).
2. Server: ingest + persist + static now-view.
3. WebSocket realtime + drill-down page.
4. Summary pipeline + decision_flags + overlap marker.
5. Codex parser (independent format-adaptation work).

## Deferred

- v1.1: read-only MCP server (highest ROI add-on — reuses all existing
  infrastructure).
- v2: active conflict notifications (gated on observed overlap frequency);
  daily digest (written standup replacement).
- Indefinite: agent-to-agent messaging.
