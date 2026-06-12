import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readNewLines } from "../src/tailer.js";

describe("readNewLines", () => {
  it("reads complete lines from an offset and leaves partial lines", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tl-"));
    const f = join(dir, "a.jsonl");
    writeFileSync(f, '{"a":1}\n{"b":2}\npartial');
    const r1 = await readNewLines(f, 0);
    expect(r1.lines).toEqual(['{"a":1}', '{"b":2}']);

    appendFileSync(f, ' done\n{"c":3}\n');
    const r2 = await readNewLines(f, r1.newOffset);
    expect(r2.lines).toEqual(["partial done", '{"c":3}']);

    const r3 = await readNewLines(f, r2.newOffset);
    expect(r3.lines).toEqual([]);
  });
});
