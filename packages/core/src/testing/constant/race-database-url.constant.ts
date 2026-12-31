// Known before any effect runs: it decides which tests are skipped
export const raceDatabaseUrl = process.env.RONDO_TEST_DATABASE_URL ?? '';
