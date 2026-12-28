// Lint for the server, scripts, API tests and page. `bun run lint` runs this.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import react from '@eslint-react/eslint-plugin';
import globals from 'globals';

// Relative paths include ../shared/, the modules the page uses too.
const SERVER_ONLY = { regex: '^(?!node:|bun(:|$)|\\.)', message: 'Server: Bun built-ins, node:* and shared/ only (AGENTS.md hard rule 1).' };

const TITLE_ATTR = {
  selector: 'JSXOpeningElement[name.type="JSXIdentifier"][name.name=/^[a-z]/] > JSXAttribute[name.name="title"]',
  message: 'No browser title hints: use Tip or data-tip (docs/DESIGN.md, Tooltip).',
};
const SVG_TITLE = {
  selector: 'JSXOpeningElement[name.type="JSXIdentifier"][name.name="title"]',
  message: 'No SVG <title> hints: use data-tip, with data-tipat on a long line (docs/DESIGN.md, Tooltip).',
};
const USE_UI = 'Use the shared parts in web/src/ui: menus.tsx (Menu, Pop, PopAt, DayPop, Ctx*), Dialog.tsx, fields.tsx, Tip.tsx, authForm.tsx (web/ARCHITECTURE.md, Radix usage).';
// no-restricted-imports sees only import statements.
const RADIX_IMPORT = { selector: 'ImportExpression[source.value=/^@radix-ui/]', message: USE_UI };

const unsafeOff = {
  '@typescript-eslint/no-unsafe-assignment': 'off',
  '@typescript-eslint/no-unsafe-member-access': 'off',
  '@typescript-eslint/no-unsafe-argument': 'off',
  '@typescript-eslint/no-unsafe-return': 'off',
  '@typescript-eslint/no-unsafe-call': 'off',
};

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'web/test/classic/**', 'tests/ui/**', 'data/**', '.data-*/**', '_issues/**', '.shots/**', '*.mjs'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { project: ['./tsconfig.json', './web/tsconfig.json'], tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    rules: {
      // Async onClick handlers are fine; fire-and-forget calls are written `void x()`.
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false, arguments: false } }],
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      // False positives on store.subscribe and similar.
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      // House style: `!` right after a guard; with noUncheckedIndexedAccess it carries meaning.
      '@typescript-eslint/no-non-null-assertion': 'off',
      // The parsers match control characters on purpose.
      'no-control-regex': 'off',
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    files: ['server/**/*.ts', 'scripts/**/*.ts', 'tests/api/**/*.ts'],
    languageOptions: { globals: { ...globals.node, Bun: 'readonly' } },
    rules: {
      'no-restricted-imports': ['error', { patterns: [SERVER_ONLY] }],
    },
  },
  {
    files: ['server/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        // The plan model (#716, decision 190) is the one part of the page the server reads.
        patterns: [SERVER_ONLY, { regex: '^(\\.\\./)+web/(?!src/model/(?!.*\\.\\.))', message: 'Server: from web/, only the plan model in web/src/model.' }],
      }],
    },
  },
  // shared/ runs in the server and the browser alike: pure TypeScript, importing only its own files.
  {
    files: ['shared/**/*.ts'],
    ignores: ['shared/**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: '^(?!\\./)', message: 'shared/ is used by the server and the page: no packages, node:* or bun:*, and nothing outside shared/.' }],
      }],
    },
  },
  // JsonVal is `any` at the JSON boundary until it takes `unknown`; String(v) there is the old server's str(v) on purpose.
  // The AI tools (server/mcp) read the API's replies the same way.
  {
    files: ['server/compat.ts', 'server/diff.ts', 'server/plans.ts', 'server/routes.ts', 'server/integrations/**/*.ts', 'server/mcp/**/*.ts'],
    rules: { ...unsafeOff, '@typescript-eslint/no-base-to-string': 'off' },
  },
  // The API suite reads replies as untyped JSON, as a client would.
  { files: ['tests/api/**/*.ts'], rules: { ...unsafeOff, '@typescript-eslint/no-explicit-any': 'off' } },
  { files: ['web/**/*.{ts,tsx}', 'tests/visual/**/*.ts'], languageOptions: { globals: { ...globals.browser } } },
  {
    files: ['web/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, '@eslint-react': react.configs['recommended-type-checked'].plugins['@eslint-react'] },
    rules: {
      ...reactHooks.configs['recommended-latest'].rules,
      '@eslint-react/no-array-index-key': 'warn',
      // Hard rule 6: plan data reaches the page only through React.
      '@eslint-react/dom-no-dangerously-set-innerhtml': 'error',
      'no-restricted-syntax': ['error', TITLE_ATTR, SVG_TITLE],
      '@eslint-react/web-api-no-leaked-timeout': 'warn',
    },
  },
  // One place sets up each Radix part, so placement, focus, closing and looks can't drift apart (#977). A part no wrapper
  // covers yet gets one there.
  {
    files: ['web/src/**/*.{ts,tsx}'],
    ignores: ['web/src/ui/**', 'web/src/model/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: '^@radix-ui/', message: USE_UI }],
      }],
      'no-restricted-syntax': ['error', TITLE_ATTR, SVG_TITLE, RADIX_IMPORT],
    },
  },
  // The map's dependency lines keep their <title> (decision 59).
  { files: ['web/src/surfaces/mapLayout.tsx'], rules: { 'no-restricted-syntax': ['error', TITLE_ATTR, RADIX_IMPORT] } },
  {
    files: ['web/src/model/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: '^(react|react-dom|@radix-ui/.*|\\.\\./(state|surfaces|ui)/.*)$', message: 'src/model is pure TypeScript: no React, no store, no DOM.' }],
      }],
      // The server runs the model too (#716): nothing of the browser's.
      'no-restricted-globals': ['error', ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'location', 'fetch', 'XMLHttpRequest', 'requestAnimationFrame']
        .map(name => ({ name, message: 'src/model runs on the server too (decision 190): no browser globals.' }))],
      // The model coerces untyped plan, CSV and sheet values with String(v) on purpose, as the classic model did.
      '@typescript-eslint/no-base-to-string': 'off',
    },
  },
  // norm() and the sample builder take loose JSON until they take `unknown`.
  { files: ['web/src/model/core.ts'], rules: { ...unsafeOff, '@typescript-eslint/no-explicit-any': 'off' } },
  // The golden tests run the classic JS model in node:vm; its values are untyped.
  {
    files: ['web/test/**/*.ts'],
    ...tseslint.configs.disableTypeChecked,
    rules: { ...tseslint.configs.disableTypeChecked.rules, '@typescript-eslint/no-explicit-any': 'off' },
  },
);
