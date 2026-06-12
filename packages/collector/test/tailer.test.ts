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

  it("returns no lines and an unchanged offset when no newline arrived yet", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tl-"));
    const f = join(dir, "a.jsonl");
    writeFileSync(f, '{"a":1}\n');
    const r1 = await readNewLines(f, 0);

    appendFileSync(f, '{"b":');
    const r2 = await readNewLines(f, r1.newOffset);
    expect(r2.lines).toEqual([]);
    expect(r2.newOffset).toBe(r1.newOffset);
  });

  it("computes byte-exact offsets when a multi-byte char is split across appends", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tl-"));
    const f = join(dir, "a.jsonl");
    const line1 = '{"text":"修复注册页的 bug"}';
    writeFileSync(f, line1 + "\n");
    const r1 = await readNewLines(f, 0);
    expect(r1.lines).toEqual([line1]);
    expect(r1.newOffset).toBe(Buffer.byteLength(line1 + "\n", "utf8"));

    // Append the first 4 bytes of "中文行" — cuts "文" (3 bytes) in half.
    const tail = Buffer.from("中文行", "utf8");
    appendFileSync(f, tail.subarray(0, 4));
    const r2 = await readNewLines(f, r1.newOffset);
    expect(r2.lines).toEqual([]);
    expect(r2.newOffset).toBe(r1.newOffset);

    appendFileSync(f, tail.subarray(4));
    appendFileSync(f, "\n");
    const r3 = await readNewLines(f, r2.newOffset);
    expect(r3.lines).toEqual(["中文行"]);
    expect(r3.newOffset).toBe(r2.newOffset + Buffer.byteLength("中文行\n", "utf8"));
  });
});
