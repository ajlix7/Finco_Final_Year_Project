// .env is loaded by the npm test script (--env-file-if-exists), before Jest
// starts, so every test file sees TEST_DATABASE_URL. Without it, the
// database tests are skipped.
process.env.NODE_ENV = 'test';
// The API under test must use the test database, never finco_dev.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DATABASE_URL ??= 'postgres://finco:finco@localhost:5432/finco_test';
// A fixed secret for tests only.
process.env.JWT_SECRET ??= 'test-only-secret-not-for-any-real-environment';
