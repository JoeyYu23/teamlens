import { open } from "node:fs/promises";

export interface ReadResult {
  lines: string[];
  newOffset: number;
}

export async function readNewLines(path: string, offset: number): Promise<ReadResult> {
  const fh = await open(path, "r");
  try {
    const { size } = await fh.stat();
    if (size <= offset) return { lines: [], newOffset: offset };
    const buf = Buffer.alloc(size - offset);
    await fh.read(buf, 0, buf.length, offset);
    const text = buf.toString("utf8");
    const lastNl = text.lastIndexOf("\n");
    if (lastNl === -1) return { lines: [], newOffset: offset };
    const complete = text.slice(0, lastNl);
    const lines = complete.length ? complete.split("\n") : [];
    return { lines, newOffset: offset + Buffer.byteLength(complete, "utf8") + 1 };
  } finally {
    await fh.close();
  }
}
