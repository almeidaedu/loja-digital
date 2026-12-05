import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import jsxA11y from 'eslint-plugin-jsx-a11y';

export default [
  { ignores: ['dist', 'node_modules', 'public', 'coverage'] },

  js.configs.recommended,

  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: 'detect' } },
    plugins: {
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      'jsx-a11y': jsxA11y,
    },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,

      // Sem type-checker no projeto (decisão registrada no refactor-plan), e a
      // alternativa seria anotar propTypes em toda a árvore — custo alto para
      // um projeto que vai virar TS no `sdk/`. O que sobra de verdade contra
      // erro de nome é o `no-undef` do recommended, que fica ligado.
      'react/prop-types': 'off',

      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      // `_` como descarte é convenção; constante exportada em MAIÚSCULA que só
      // é lida em outro arquivo não deve acusar.
      'no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],

      // Ratchet de acessibilidade. Na primeira passada estas regras acusaram 26
      // erros, todos em arquivos de fases futuras (Checkout, Account,
      // AdminProducts, Orders, ExitPopup) — corrigir tudo agora seria editar
      // sete arquivos fora de fase. Como `warn`, o `eslint .` sai com código 0
      // e pode virar gate agora, e os achados continuam na saída.
      // Cada fase zera os do arquivo que ela toca e a regra que chegar a zero
      // volta para `error` na hora — é isso que impede código novo de entrar
      // torto. A Fase 16 fecha o que sobrar e liga `--max-warnings 0`.
      // Qualquer OUTRA regra de a11y já é erro.
      'jsx-a11y/label-has-associated-control': 'warn', // Checkout(9), AdminProducts(8), Account(3)
      'jsx-a11y/click-events-have-key-events': 'warn', // AdminProducts(1), Orders(1)
      'jsx-a11y/no-static-element-interactions': 'warn', // AdminProducts(1)
      'jsx-a11y/interactive-supports-focus': 'warn', // Orders(1)
      // Zerada na Fase 7b: era só o overlay do ExitPopup, que virou `ui/Modal`.
      'jsx-a11y/no-noninteractive-element-interactions': 'error',
    },
  },

  {
    files: ['**/*.test.{js,jsx}', 'src/test/**/*.{js,jsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },

  {
    files: ['vite.config.js', 'eslint.config.js', 'scripts/**/*.{js,mjs}'],
    languageOptions: { globals: globals.node },
  },
];
