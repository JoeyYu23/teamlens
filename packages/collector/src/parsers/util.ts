// Shared hardening helpers for transcript parsers. All parser input is
// untrusted; these enforce the schema bounds defined in @teamlens/shared.
import type { SessionEvent } from "@teamlens/shared";

// Bounds mirror SessionEventSchema limits; the parsers are the designated clamp point.
export const MAX_TEXT = 30_000;
export const MAX_TOOL_NAME = 200;
export const MAX_TS = 64;
export const MAX_FILE_PATH = 1024;
// Bounds mirror SessionMetaSchema limits.
export const MAX_SESSION_ID = 128;
export const MAX_PROJECT_PATH = 1024;
export const MAX_GIT_BRANCH = 256;

export type ParsedEvent = Omit<SessionEvent, "toolName"> & { toolName?: string };

export interface LineMeta {
  sessionId: string;
  projectPath: string;
  gitBranch?: string;
  ts: string;
}

// Slicing UTF-16 can split a surrogate pair; toWellFormed repairs the cut edge.
export function clamp(s: string, max: number): string {
  return s.length > max ? s.slice(0, max).toWellFormed() : s;
}

// JSON.parse succeeds for literal null/true/42/arrays; only plain objects are usable lines.
export function parseRecord(raw: string): Record<string, unknown> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

// Narrow an unknown value to a plain object record (arrays excluded).
export function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
