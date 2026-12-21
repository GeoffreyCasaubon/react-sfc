# RSFC — React Single File Components

Vue-style SFCs, built for React. Co-locate script, template, and styles in a single `.rsfc` file with full TypeScript and CSS Modules support.

```html
<script setup lang="ts">
import { useState } from 'react'

const [count, setCount] = useState(0)
const double = count * 2
</script>

<template>
<div className={styles.card}>
  <p>{count} × 2 = {double}</p>
  <button className={styles.btn} onClick={() => setCount(count + 1)}>
    Increment
  </button>
</div>
</template>

<style module>
.card { padding: 2rem; border-radius: 8px; background: #1b211d; }
.btn  { background: #42b883; color: #003823; border: none; cursor: pointer; }
</style>
```

## Packages

| Package | Description |
|---|---|
| [`@g-casau/rsfc-vite-plugin`](./packages/vite-plugin) | Vite plugin |
| [`@g-casau/rsfc-webpack-loader`](./packages/webpack-loader) | Webpack / Next.js loader |
| [`@g-casau/rsfc-core`](./packages/core) | Parser + generator |
| [`@g-casau/rsfc-cli`](./packages/cli) | CLI (`rsfc compile`, `rsfc parse`) |

## Quick Start

### Vite

The RSFC Vite plugin requires Vite 8 and Node.js 20.19+ or 22.12+ (following Vite's supported Node release lines).

```bash
npm install -D @g-casau/rsfc-vite-plugin @vitejs/plugin-react
```

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import rsfc from '@g-casau/rsfc-vite-plugin'

export default defineConfig({ plugins: [rsfc(), react()] })
```

#### React Fast Refresh

With Vite 8 and `@vitejs/plugin-react` 6, opt in on both sides:

```ts
// vite.config.ts (imports as above)
export default defineConfig({
  plugins: [
    rsfc({ reactRefresh: true }),
    react({ include: /\.(?:[jt]sx?|rsfc)$/ }),
  ],
})
```

Regular CSS declaration edits still update without re-rendering the component
when the generated JavaScript and style imports stay the same. The React
plugin handles template and script updates, including browser-side
`<clientScript>` code. React decides whether state can be preserved: changing
hook signatures can remount a component, and incompatible export changes can
fall back to a full page reload. Changing scoped markup, style imports, or
CSS Modules class keys also reloads the page so styles and markup stay in sync.
Refresh instrumentation is disabled for production builds, server rendering,
and when Vite HMR is off.

### Testing `.rsfc` with Vitest

In a Vite 8 React project, add Vitest 4.1.4 or later in the 4.x line:

```bash
npm install -D vitest@^4.1.4
```

Vitest reads the `vite.config.ts` above, including `rsfc()`. A separate RSFC
transformer or a precompile step is not needed. If you use a separate
`vitest.config.ts`, [merge in the Vite config](https://vitest.dev/config/) or
register both the RSFC and React plugins there.

```html
<!-- Badge.rsfc -->
<template>
  <span className={styles.badge}>Ready</span>
</template>

<style module>
.badge { font-weight: bold; }
</style>
```

```tsx
// Badge.test.tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import Badge from './Badge.rsfc'

it('renders an RSFC with a CSS Modules class', () => {
  const html = renderToStaticMarkup(<Badge />)
  expect(html).toMatch(/<span class="[^"]+">Ready<\/span>/)
})
```

Run `npx vitest run`. This example uses Vitest's Node environment; it does not
need a browser or a DOM emulator. The repo's
[consumer fixture](./packages/playground-vite/src/consumer.test.tsx) tests
CSS Modules and scoped markup against the workspace build. In this repo, run
`pnpm build` then `pnpm --filter playground-vite test` after installing dependencies.

RSFC does not provide a Jest transformer or a custom snapshot serializer.
Exact `.rsfc` source lines in Vitest stack traces are not guaranteed.

### Next.js

```bash
npm install -D @g-casau/rsfc-webpack-loader
```

```ts
// next.config.ts
const nextConfig = {
  webpack(config) {
    config.module.rules.push({
      test: /\.rsfc$/,
      use: [
        { loader: 'babel-loader', options: { presets: [['@babel/preset-react', { runtime: 'automatic' }], '@babel/preset-typescript'] } },
        { loader: '@g-casau/rsfc-webpack-loader' },
      ],
    })
    return config
  },
}
export default nextConfig
```

### TypeScript

Add a declaration file so TypeScript recognises `.rsfc` imports:

```ts
// rsfc.d.ts
declare module '*.rsfc' {
  import type { FC } from 'react'
  const Component: FC
  export default Component
}
```

## Blocks

| Block | Description |
|---|---|
| `<script setup lang="ts">` | Shorthand: imports hoisted, code runs in component scope, default export generated automatically |
| `<script lang="ts">` | Full control — write and export the component function yourself |
| `<template>` | JSX returned by the component. `styles` is in scope automatically when a `<style module>` block is present |
| `<style module>` | CSS Modules — class names are hashed, `styles.*` injected into scope |
| `<style scoped>` | Scoped via a unique `data-v-*` attribute — no class renaming |
| `<style lang="scss">` | Preprocessor support (Sass, Less, Stylus) |
| `<clientScript>` | Browser-only code, skipped during SSR |
| `<docs>` | Embedded Markdown documentation, readable via `parseFile()` |
| `<anything>` | Custom blocks — handle via `customBlockTransforms` in the plugin |

## VS Code Extension

Install the RSFC extension for syntax highlighting, IntelliSense, and CSS Module autocompletion.

**[Download .vsix from GitHub Releases](https://github.com/GeoffreyCasaubon/react-sfc/releases/tag/v0.2.0-vscode)**

Install via _Extensions → Install from VSIX…_ in VS Code.

## Examples

| File | Demonstrates |
|---|---|
| [`Counter.rsfc`](./examples/Counter.rsfc) | `<script setup>`, `<style module>`, `useState` |
| [`TodoList.rsfc`](./examples/TodoList.rsfc) | List rendering, conditional classes, form handling |
| [`UserCard.rsfc`](./examples/UserCard.rsfc) | Explicit `<script>`, `<style scoped>`, props typing, `<docs>` |
| [`ThemeToggle.rsfc`](./examples/ThemeToggle.rsfc) | `<clientScript>` for browser-only side effects |
| [`UserProfile.rsfc`](./examples/UserProfile.rsfc) | Async data, `<graphql>` custom block |

## Development

```bash
pnpm install          # install workspace dependencies
pnpm build            # build all packages
pnpm test             # run tests
pnpm test:coverage    # coverage report
pnpm dev:playground-vite   # http://localhost:5173
pnpm dev:playground-next   # http://localhost:3000
```

Requires Node.js 20.19+ or 22.12+ and pnpm 9+.

## License

MIT © 2026 Geoffrey Casaubon
