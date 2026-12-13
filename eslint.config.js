import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  // Lint only the project's own code. ESLint does not read .gitignore, and the
  // other folders at the root hold build output, dependencies, and local tools.
  { ignores: ['*', '!src/', '!api/', '!tests/', '!scripts/', '!*.config.*'] },
  js.configs.recommended,
  {
    files: ['api/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        fetch: 'readonly',
      },
    },
  },
  {
    // Unit tests run under node --test.
    files: ['tests/**/*.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // The measurement scripts also hand functions to Playwright, which runs
    // them in the page.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  ...tseslint.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      // Unused code is already enforced by tsc (noUnusedLocals/noUnusedParameters).
      '@typescript-eslint/no-unused-vars': 'off',
      // React Three Fiber elements take three.js props such as position, args,
      // and attach, which this rule reports as unknown DOM attributes.
      'react/no-unknown-property': 'off',

      // Warnings in the editor. npm run lint allows no warnings, so CI still fails on them.
      '@typescript-eslint/no-explicit-any': 'warn',
      'react-hooks/exhaustive-deps': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
  {
    // The sketchbook's React Three Fiber code mutates three.js uniforms and refs
    // in frame callbacks and syncs canvas interaction state in effects, which
    // the React Compiler purity rules report. Its scene is a focusable
    // role="application" element with pointer handlers, which the two jsx-a11y
    // rules treat as a non-interactive element.
    files: ['src/components/SketchbookTerrain/**/*.{ts,tsx}'],
    rules: {
      'react-hooks/immutability': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'jsx-a11y/no-noninteractive-element-interactions': 'off',
      'jsx-a11y/no-noninteractive-tabindex': 'off',
    },
  },
  {
    // The module exports the provider together with its hook.
    files: ['src/context/GyroscopeContext.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
)
