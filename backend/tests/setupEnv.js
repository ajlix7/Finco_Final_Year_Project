// .env is loaded by the npm test script (--env-file-if-exists), before Jest
// starts, so every test file sees TEST_DATABASE_URL. Without it, the
// database tests are skipped.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://finco:finco@localhost:5432/finco_test';
