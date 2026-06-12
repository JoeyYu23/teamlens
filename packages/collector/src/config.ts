import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export const ConfigSchema = z.object({
  serverUrl: z.string().max(512),
  token: z.string().min(1).max(256),
  // Entries must be absolute paths: an empty or relative entry would make
  // isAllowed match unintended paths, breaking the privacy boundary.
  allowlist: z.array(z.string().startsWith("/").max(1024)).max(200),
});
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const path = join(homedir(), ".teamlens", "config.json");
  return ConfigSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

export function isAllowed(projectPath: string, allowlist: string[]): boolean {
  return allowlist.some((entry) => {
    // Normalize trailing slashes ("/a/b/" -> "/a/b") but keep root as "/".
    const dir = entry.length > 1 ? entry.replace(/\/+$/, "") : entry;
    // Defense in depth: schema already rejects non-absolute entries.
    if (!dir.startsWith("/")) return false;
    return projectPath === dir || projectPath.startsWith(dir === "/" ? "/" : `${dir}/`);
  });
}
