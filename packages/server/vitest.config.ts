import { defineConfig } from "vitest/config";

// Test files share the teamlens_test database and each suite deletes all rows
// in beforeAll; parallel file execution would interleave and corrupt fixtures.
export default defineConfig({
  test: { fileParallelism: false },
});
