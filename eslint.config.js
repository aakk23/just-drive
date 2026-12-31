import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'playwright-report', 'test-results', 'android'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/{engine,physics,diagnostics,vehicle,world,environment,weather,traffic,audio,controls,easterEgg}/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'Simulation and engine modules must not import React.' },
            { name: 'react-dom', message: 'Simulation and engine modules must not import React DOM.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/vehicle/**/*.ts', 'src/controls/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'Simulation modules must not import React.' },
            { name: 'react-dom', message: 'Simulation modules must not import React DOM.' },
            {
              name: '@dimforge/rapier3d',
              message: 'VehicleDynamics and controls must communicate through the PhysicsWorld adapter only.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['*.config.{ts,js}', 'tests/**/*.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },
);
