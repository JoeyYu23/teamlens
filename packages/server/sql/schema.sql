create table if not exists teams (
  id serial primary key,
  name text not null
);

create table if not exists members (
  id serial primary key,
  team_id int not null references teams(id),
  name text not null,
  collector_token text not null unique
);

create table if not exists sessions (
  id text primary key,
  team_id int not null references teams(id),
  member_id int not null references members(id),
  tool text not null check (tool in ('claude_code', 'codex')),
  project_path text not null,
  git_branch text,
  status text not null default 'active' check (status in ('active', 'idle', 'ended')),
  started_at timestamptz not null,
  last_activity_at timestamptz not null
);
create index if not exists sessions_status_idx on sessions(status, last_activity_at);

create table if not exists events (
  id bigserial primary key,
  session_id text not null references sessions(id),
  ts timestamptz not null,
  type text not null check (type in ('user_prompt', 'assistant_msg', 'tool_use', 'tool_result')),
  tool_name text,
  text text not null,
  files_touched text[] not null default '{}'
);
create index if not exists events_session_idx on events(session_id, id);

create table if not exists summaries (
  session_id text primary key references sessions(id),
  one_liner text not null default '',
  current_task text not null default '',
  status_emoji text not null default '🔧',
  files_touched_agg text[] not null default '{}',
  decision_flags jsonb not null default '[]',
  dirty boolean not null default true,
  -- Sweep cursor: highest events.id already summarized. An id cursor (not ts)
  -- is immune to collector/server clock skew stranding events forever.
  last_event_id bigint not null default 0,
  updated_at timestamptz not null default now()
);
-- Idempotent upgrade for databases created before the cursor existed.
alter table summaries add column if not exists last_event_id bigint not null default 0;

insert into teams (id, name) values (1, 'default') on conflict do nothing;
-- Explicit-id seed does not advance the serial sequence; bump it so future inserts don't collide.
select setval('teams_id_seq', (select max(id) from teams));
insert into members (team_id, name, collector_token)
  values (1, 'ycy', 'dev-token-ycy') on conflict do nothing;
