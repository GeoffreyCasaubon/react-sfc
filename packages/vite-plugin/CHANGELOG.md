# @g-casau/rsfc-vite-plugin

## 1.2.0

### Minor Changes

- 67e25fa: Add opt-in React Fast Refresh for Vite 8. Compatible edits to templates, scripts and client scripts preserve state, while CSS-only changes update styles. Incompatible edits fall back to a full reload. Require the Node.js versions supported by Vite 8.

### Patch Changes

- cf645ae: Add camelCase aliases for dashed CSS Module class names while preserving their original keys. Keep the consumer packages aligned with the compiler so editor suggestions match the runtime module bindings.
- Updated dependencies [cf645ae]
- Updated dependencies [67e25fa]
  - @g-casau/rsfc-core@1.2.0

## 1.0.0

### Major Changes

- Initial stable release — 1.0.0.

  Full feature set:

  - `@g-casau/rsfc-core` — zero-dep parser + generator, `defineProps<T>()` macro (incl. multi-line types), scoped/module CSS, CSS preprocessors (Sass/Less/Stylus), V3 source maps
  - `@g-casau/rsfc-vite-plugin` — Vite 5+ integration, smart HMR (style-only vs full), custom block transforms
  - `@g-casau/rsfc-webpack-loader` — Webpack 5+ / Next.js 15 integration
  - `@g-casau/rsfc-cli` — `rsfc compile` (standalone JS via esbuild) + `rsfc parse`
  - `@g-casau/rsfc-typescript-plugin` — tsserver Language Service Plugin for prop inference in any IDE

### Patch Changes

- Updated dependencies
  - @g-casau/rsfc-core@1.0.0
