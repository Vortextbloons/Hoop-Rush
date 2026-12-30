import tseslint from 'typescript-eslint';

const typeChecked = process.env.ESLINT_TYPE_CHECK === '1';

export function sharedEslintBase(tsconfigRootDir) {
  return tseslint.config(
    { ignores: ['dist/', '**/*.gen.ts'] },
    {
      files: ['**/*.ts'],
      extends: [typeChecked ? tseslint.configs.strictTypeChecked : tseslint.configs.recommended],
      rules: {
        ...(typeChecked
          ? { '@typescript-eslint/no-meaningless-void-operator': 'off' }
          : {
              '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
              ],
            }),
      },
      ...(typeChecked
        ? {
            languageOptions: {
              parserOptions: {
                projectService: {},
                tsconfigRootDir,
              },
            },
          }
        : {}),
    },
    ...(typeChecked
      ? [
          {
            files: ['**/*.test.ts', '**/*.slow-test.ts', '**/*.ui-test.ts'],
            extends: [tseslint.configs.disableTypeChecked],
          },
        ]
      : []),
  );
}
