// .env is loaded by the npm test script (--env-file-if-exists), before Jest
// starts, so every test file sees TEST_DATABASE_URL. Without it, the
// database tests are skipped.
process.env.NODE_ENV = 'test';
// Supertest uses an in-process app. Proxy tests pass an explicit transport.
process.env.API_TRANSPORT = 'https';
process.env.DATABASE_URL ??= 'postgres://finco:finco@localhost:5432/finco_test';

if (process.env.REQUIRE_ACCEPTANCE_ENV === 'true') {
  const required = [
    'TEST_DATABASE_URL',
    'TEST_MIGRATION_DATABASE_URL',
    'TEST_TLS_CERT_FILE',
    'TEST_TLS_KEY_FILE',
  ];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing acceptance test settings: ${missing.join(', ')}`);
}
