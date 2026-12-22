import js from '@eslint/js';
import globals from 'globals';
import boundaries from 'eslint-plugin-boundaries';
import prettier from 'eslint-config-prettier';

export default [
  { ignores: ['node_modules/', 'coverage/', 'migrations/'] },

  js.configs.recommended,

  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },

  // Modular monolith boundaries, checked on src/ only.
  {
    files: ['src/**/*.js'],
    plugins: { boundaries },
    settings: {
      'boundaries/include': ['src/**/*.js'],
      'boundaries/elements': [
        { type: 'module', pattern: 'src/modules/*', capture: ['name'] },
        { type: 'shared', pattern: 'src/shared' },
        { type: 'config', pattern: 'src/config' },
        // last: files directly in src/ (app.js, server.js)
        { type: 'app', pattern: 'src' },
      ],
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            // npm packages and Node built-ins
            { allow: { to: { module: { origin: ['external', 'core'] } } } },
            // config depends on nothing in src
            // shared code may use config and other shared code, never a module
            {
              from: { element: { type: 'shared' } },
              allow: { to: { element: { type: ['shared', 'config'] } } },
            },
            // a module may use any of its own files ...
            {
              from: { element: { type: 'module' } },
              allow: {
                to: {
                  element: {
                    type: 'module',
                    captured: { name: '{{ from.element.captured.name }}' },
                  },
                },
              },
            },
            // ... plus shared, config, and another module's index.js only
            {
              from: { element: { type: 'module' } },
              allow: { to: { element: { type: ['shared', 'config'] } } },
            },
            {
              from: { element: { type: ['module', 'app'] } },
              allow: { to: { element: { type: 'module', fileInternalPath: 'index.js' } } },
            },
            // app.js and server.js wire everything together
            {
              from: { element: { type: 'app' } },
              allow: { to: { element: { type: ['app', 'shared', 'config'] } } },
            },
          ],
        },
      ],
    },
  },

  {
    files: ['tests/**/*.js', '**/*.test.js'],
    languageOptions: { globals: { ...globals.jest } },
  },

  prettier,
];
