import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.expo/**', '**/.expo-build/**'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['apps/mobile/babel.config.cjs'], languageOptions: { globals: { module: 'readonly' } } },
  {
    files: ['apps/mobile/metro.config.js', 'apps/mobile/plugins/*.cjs'],
    languageOptions: {
      globals: { require: 'readonly', __dirname: 'readonly', module: 'readonly', process: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['packages/game-core/src/**/*.ts', 'packages/room-core/src/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-globals': [
        'error',
        'document',
        'window',
        'fetch',
        'setTimeout',
        'setInterval',
        'clearTimeout',
        'clearInterval',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'localStorage',
        'sessionStorage',
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Inject RandomSource instead of using ambient randomness.' },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'The game core must remain platform-independent and side-effect free.' },
          ],
        },
      ],
    },
  },
);
