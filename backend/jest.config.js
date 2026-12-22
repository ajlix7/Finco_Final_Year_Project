export default {
  testEnvironment: 'node',
  // Native ES modules: no Babel transform.
  transform: {},
  roots: ['<rootDir>/src', '<rootDir>/tests'],
  // Tests get a placeholder database URL; the pool only connects when a query runs.
  setupFiles: ['<rootDir>/tests/setupEnv.js'],
  collectCoverageFrom: ['src/**/*.js', '!src/server.js'],
};
