// @ts-check
import next from '@next/eslint-plugin-next'
import { defineConfig, globalIgnores } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import ts from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['.next/', 'next-env.d.ts', 'data/', 'test-results/', '.studio/']),
  ts.configs.recommended,
  reactHooks.configs.flat.recommended,
  next.configs['core-web-vitals'],
  {
    rules: {
      eqeqeq: 'error',
      'prefer-const': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      'no-restricted-syntax': ['error', {
        selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
        message: 'dangerouslySetInnerHTML lets saved text run as code. Show the text as children instead.',
      }],
    },
  },
])
