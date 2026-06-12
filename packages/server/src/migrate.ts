import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pool } from "./db.js";

// Compiled file lives in dist/, schema stays in sql/ (sibling of dist).
const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../sql/schema.sql"), "utf8");
await pool.query(sql);
console.log("migrated");
await pool.end();
