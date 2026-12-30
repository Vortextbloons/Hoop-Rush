import tseslint from 'typescript-eslint';
import { sharedEslintBase } from '../../eslint.base.config.js';
const domainImports = [
  { group: ['*svelte*'], message: 'Engine domain must not import Svelte' },
  { group: ['*dexie*'], message: 'Engine domain must not import persistence' },
  { group: ['node:*'], message: 'Engine domain must not import Node APIs' },
  { group: ['*worker*'], message: 'Engine domain must not import workers' },
  {
    group: ['*supabase*'],
    message: 'Engine domain must not import network services',
  },
  {
    group: ['*fetch*', '*browser*'],
    message: 'Engine domain must not import network/browser APIs',
  },
];
const leagueBoundary = {
  group: ['../cap-rush/**', '**/cap-rush/**'],
  message: 'Use shared league logic instead of importing Cap Rush internals.',
};
const restrictImports = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
});

const testSupport = {
  group: ['**/*-test-support*', '**/test-helpers*', '**/testing/**'],
  message: 'Engine test support modules may only be imported by test files.',
};
export default tseslint.config(
  ...sharedEslintBase(import.meta.dirname),
  {
    files: ['src/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'engine simulation must use injected seeded RNG (createRng)',
        },
        {
          object: 'Date',
          property: 'now',
          message: 'engine code must not read the wall clock; inject clocks',
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'performance', message: 'engine code must not read the wall clock; inject clocks' },
      ],
    },
  },
  {
    files: ['src/**/*.test.ts', 'src/**/*.slow-test.ts'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'engine tests must use injected seeded RNG (createRng)',
        },
        {
          object: 'Date',
          property: 'now',
          message: 'engine tests must not seed from the wall clock',
        },
      ],
    },
  },
  {
    files: ['src/**'],
    ignores: ['src/**/*.test.ts', 'src/**/*.slow-test.ts'],
    rules: restrictImports(testSupport),
  },
  {
    files: [
      'src/sim/**',
      'src/domain/**',
      'src/game/**',
      'src/projection/**',
      'src/modes/**',
      'src/bracket/**',
      'src/challenge/**',
      'src/offseason/**',
      'src/wire/**',
    ],
    rules: restrictImports(...domainImports),
  },
  {
    files: ['src/modes/{full-court,shared}/**'],
    rules: restrictImports(...domainImports, leagueBoundary, testSupport),
  },
  {
    files: [
      'src/modes/{full-court,shared}/**/*.test.ts',
      'src/modes/{full-court,shared}/**/*.slow-test.ts',
    ],
    rules: restrictImports(...domainImports, leagueBoundary),
  },
);
