import { defineConfig } from 'eslint/config'
import importPlugin from 'eslint-plugin-import'
import prettier from 'eslint-plugin-prettier/recommended'
import unicorn from 'eslint-plugin-unicorn'
import tseslint from 'typescript-eslint'

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/*.config.js',
      '**/*.config.ts',
    ],
  },
  tseslint.configs.recommended,
  unicorn.configs.recommended,
  {
    plugins: {
      import: importPlugin,
    },
    rules: {
      // Keep the usual JSDoc style, with an asterisk on each line
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      // Import plugin rules
      'import/order': [
        'error',
        {
          alphabetize: {
            order: 'asc',
            caseInsensitive: true,
          },
          'newlines-between': 'never',
        },
      ],
      // Unicorn rules customization
      'unicorn/filename-case': [
        'error',
        {
          case: 'kebabCase',
        },
      ],
    },
  },
  // Allow null in worker files (Cloudflare Workers API uses null)
  {
    files: ['**/worker/**/*.ts'],
    rules: {
      'unicorn/no-null': 'off',
    },
  },
  // Prettier must be last to override other configs
  prettier
)
