import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";
import { z } from "zod";

export const ConfigSchema = z.object({
  serverUrl: z.url().max(512),
  token: z.string().min(1).max(256),
  // Entries must be absolute paths: an empty or relative entry would make
  // isAllowed match unintended paths, breaking the privacy boundary.
  allowlist: z.array(z.string().startsWith("/").max(1024)).max(200),
});
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const path = join(homedir(), ".teamlens", "config.json");
  try {
    return ConfigSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch (err) {
    const hint =
      (err as NodeJS.ErrnoException).code === "ENOENT"
        ? 'file not found — create it with {"serverUrl": "...", "token": "...", "allowlist": ["/abs/project/dir"]}'
        : String(err);
    throw new Error(`Cannot load TeamLens config at ${path}: ${hint}`, { cause: err });
  }
}

// Lexically normalize ("." / ".." / "//" segments) and drop trailing slashes,
// keeping root as "/". Pure-lexical on purpose: no resolve/realpath, so the
// privacy decision never depends on filesystem state or symlinks.
function normalizePath(p: string): string {
  const normalized = posix.normalize(p);
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
}

export function isAllowed(projectPath: string, allowlist: string[]): boolean {
  const target = normalizePath(projectPath);
  return allowlist.some((entry) => {
    const dir = normalizePath(entry);
    // Defense in depth: schema already rejects non-absolute entries.
    if (!dir.startsWith("/")) return false;
    return target === dir || target.startsWith(dir === "/" ? "/" : `${dir}/`);
  });
}
