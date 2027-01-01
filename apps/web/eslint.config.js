import eslintPluginSvelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';

const typeChecked = process.env.ESLINT_TYPE_CHECK === '1';

export default tseslint.config(
  { ignores: ['.svelte-kit/', 'build/', 'dist/'] },
  {
    files: ['**/*.ts'],
    extends: [typeChecked ? tseslint.configs.strictTypeChecked : tseslint.configs.recommended],
    ...(typeChecked
      ? {
          languageOptions: {
            parserOptions: {
              projectService: {
                allowDefaultProject: ['bun-test-preload.ts'],
                maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 16,
              },
              tsconfigRootDir: import.meta.dirname,
            },
          },
        }
      : {}),
    rules: typeChecked
      ? {
          '@typescript-eslint/no-meaningless-void-operator': 'off',
          '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
        }
      : { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }] },
  },
  ...(typeChecked
    ? [{ files: ['**/*.test.ts', '**/*.slow-test.ts', '**/*.ui-test.ts'], extends: [tseslint.configs.disableTypeChecked] }]
    : []),
  {
    files: ['src/**/*.ts', 'src/**/*.svelte', 'src/**/*.svelte.ts'],
    ignores: ['src/**/*.test.ts', 'src/**/*.slow-test.ts', 'src/**/*.ui-test.ts', 'src/**/testing/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/testing/**', '**/fake-*', '**/*-fake-*'],
              message: 'Test doubles live under testing/ and may only be imported by test files.',
            },
          ],
        },
      ],
    },
  },
  ...(typeChecked ? [{ files: ['src/**/testing/**'], rules: { '@typescript-eslint/require-await': 'off' } }] : []),
  ...eslintPluginSvelte.configs['flat/recommended'],
  {
    files: [
      'src/lib/components/PlayerDetailDialog.svelte',
      'src/lib/components/ui/ActionLink.svelte',
      'src/lib/components/ui/ModeCard.svelte',
      'src/lib/components/basketball/HistoryEntryCard.svelte',
      'src/routes/+page.svelte',
    ],
    rules: { 'svelte/no-navigation-without-resolve': 'off' },
  },
  { files: ['**/*.svelte', '**/*.svelte.ts'], rules: { 'svelte/prefer-svelte-reactivity': 'off' } },
  {
    // Unused imports/vars slipped through Svelte files before: the
    // no-unused-vars rule above only covers **/*.ts.
    files: ['**/*.svelte'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  { files: ['**/*.svelte'], languageOptions: { parserOptions: { parser: tseslint.parser } } },
  {
    files: ['**/*.svelte.ts'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        ...(typeChecked
          ? {
              projectService: {
                allowDefaultProject: ['bun-test-preload.ts'],
                maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 16,
              },
              tsconfigRootDir: import.meta.dirname,
            }
          : {}),
      },
    },
  },
);
