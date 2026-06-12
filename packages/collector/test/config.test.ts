import { describe, it, expect } from "vitest";
import { ConfigSchema, isAllowed } from "../src/config.js";

describe("config", () => {
  it("validates config shape", () => {
    expect(() => ConfigSchema.parse({ serverUrl: "http://x", token: "t", allowlist: [] })).not.toThrow();
    expect(() => ConfigSchema.parse({ serverUrl: "http://x" })).toThrow();
  });

  it("rejects a serverUrl that is not a valid URL", () => {
    expect(() =>
      ConfigSchema.parse({ serverUrl: "not a url", token: "t", allowlist: [] }),
    ).toThrow();
  });

  it("rejects empty or non-absolute allowlist entries", () => {
    // An empty entry would match every path via startsWith("/") — privacy hole.
    expect(() =>
      ConfigSchema.parse({ serverUrl: "http://x", token: "t", allowlist: [""] }),
    ).toThrow();
    expect(() =>
      ConfigSchema.parse({ serverUrl: "http://x", token: "t", allowlist: ["relative/path"] }),
    ).toThrow();
  });

  it("allows exact dir and subdirs only", () => {
    const allow = ["/Users/ycy/teamlens"];
    expect(isAllowed("/Users/ycy/teamlens", allow)).toBe(true);
    expect(isAllowed("/Users/ycy/teamlens/packages/web", allow)).toBe(true);
    expect(isAllowed("/Users/ycy/teamlens-private", allow)).toBe(false);
    expect(isAllowed("/Users/ycy/other", allow)).toBe(false);
  });

  it("treats a trailing slash in an allowlist entry as the same directory", () => {
    const allow = ["/Users/ycy/proj/"];
    expect(isAllowed("/Users/ycy/proj", allow)).toBe(true);
    expect(isAllowed("/Users/ycy/proj/sub", allow)).toBe(true);
    expect(isAllowed("/Users/ycy/proj-private", allow)).toBe(false);
  });

  it("never matches empty or non-absolute allowlist entries (defense in depth)", () => {
    expect(isAllowed("/Users/ycy/teamlens", [""])).toBe(false);
    expect(isAllowed("/Users/ycy/teamlens", ["Users/ycy"])).toBe(false);
  });

  it("normalizes '..' so lexical traversal cannot escape an allowlisted dir", () => {
    const allow = ["/Users/ycy/teamlens"];
    expect(isAllowed("/Users/ycy/teamlens/../private", allow)).toBe(false);
    expect(isAllowed("/Users/ycy/teamlens/packages/../src", allow)).toBe(true);
  });

  it("normalizes '..' in allowlist entries", () => {
    // Entry normalizes to /Users/ycy/private.
    const allow = ["/Users/ycy/teamlens/../private"];
    expect(isAllowed("/Users/ycy/private/sub", allow)).toBe(true);
    expect(isAllowed("/Users/ycy/teamlens", allow)).toBe(false);
  });

  it("treats a '/' entry as an explicit allow-everything opt-in", () => {
    expect(isAllowed("/Users/ycy/anything", ["/"])).toBe(true);
    expect(isAllowed("/", ["/"])).toBe(true);
  });
});
