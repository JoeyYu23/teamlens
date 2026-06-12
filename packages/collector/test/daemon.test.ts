import { describe, it, expect } from "vitest";
import { decideInitialOffset } from "../src/daemon.js";

describe("decideInitialOffset", () => {
  it("reads brand-new files from 0 (created within the 10s window)", () => {
    expect(decideInitialOffset({ size: 100, birthtimeMs: 5_000 }, 9_000)).toBe(0);
  });

  it("starts older files at EOF so history is not re-pushed", () => {
    expect(decideInitialOffset({ size: 100, birthtimeMs: 5_000 }, 20_000)).toBe(100);
  });

  it("keys on creation time, so an actively-written session (fresh mtime, old birthtime) is not re-read on daemon restart", () => {
    const activeSession = { size: 4096, birthtimeMs: 0 }; // created long ago, still being appended
    expect(decideInitialOffset(activeSession, 3_600_000)).toBe(4096);
  });
});
