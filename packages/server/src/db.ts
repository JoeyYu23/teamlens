import pg from "pg";

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://localhost/teamlens",
});

// Without this handler, an idle client error (e.g. Postgres restart) would
// surface as an uncaught exception and crash the whole server process.
pool.on("error", (err) => console.error("[db] idle client error", err));
