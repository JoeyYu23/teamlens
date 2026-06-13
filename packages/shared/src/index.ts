import { z } from "zod";

// Naming boundary (intentional): the ingest path accepts camelCase wire
// fields defined here; read endpoints emit snake_case DB column projections.
export const ToolSchema = z.enum(["claude_code", "codex"]);
export type Tool = z.infer<typeof ToolSchema>;

export const EventTypeSchema = z.enum([
  "user_prompt",
  "assistant_msg",
  "tool_use",
  "tool_result",
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const SessionEventSchema = z.object({
  ts: z.string().max(64),
  type: EventTypeSchema,
  toolName: z.string().max(200).optional(),
  text: z.string().max(30_000),
  filesTouched: z.array(z.string().max(1024)).max(100).default([]),
});
export type SessionEvent = z.infer<typeof SessionEventSchema>;

export const SessionMetaSchema = z.object({
  sessionId: z.string().min(1).max(128),
  tool: ToolSchema,
  projectPath: z.string().max(1024),
  gitBranch: z.string().max(256).optional(),
  startedAt: z.string().max(64),
});
export type SessionMeta = z.infer<typeof SessionMetaSchema>;

export const IngestBatchSchema = z.object({
  session: SessionMetaSchema,
  events: z.array(SessionEventSchema).min(1).max(500),
});
export type IngestBatch = z.infer<typeof IngestBatchSchema>;
