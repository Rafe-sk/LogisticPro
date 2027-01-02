import js from '@eslint/js'
import globals from 'globals'
import react from '@eslint-react/eslint-plugin'
import reactRefresh from 'eslint-plugin-react-refresh'

export default [
  { ignores: ['dist'] },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    settings: react.configs.recommended.settings,
    plugins: {
      ...react.configs.recommended.plugins,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    files: ['*.config.js', 'proxy.js', 'test/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['cypress/**/*.js'],
    languageOptions: {
      globals: { Cypress: 'readonly', cy: 'readonly', expect: 'readonly', ...globals.mocha },
    },
  },
]
