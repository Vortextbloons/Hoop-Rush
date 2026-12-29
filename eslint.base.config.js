import tseslint from 'typescript-eslint';

export function sharedEslintBase(tsconfigRootDir) {
  return tseslint.config(
    { ignores: ['dist/', '**/*.gen.ts'] },
    {
      files: ['**/*.ts'],
      extends: [tseslint.configs.strictTypeChecked],
      rules: {
        '@typescript-eslint/no-meaningless-void-operator': 'off',
      },
      languageOptions: {
        parserOptions: {
          projectService: {},
          tsconfigRootDir,
        },
      },
    },
    {
      files: ['**/*.test.ts'],
      rules: {
        // Bun test matchers like `.rejects`/`.resolves` are awaited, so void-expression linting does not apply.
        '@typescript-eslint/await-thenable': 'off',
        '@typescript-eslint/no-confusing-void-expression': 'off',
      },
    },
  );
}
