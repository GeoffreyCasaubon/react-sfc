# @g-casau/rsfc-webpack-loader

## 1.2.0

### Minor Changes

- 7380895: Support Next.js 16 App Router with both Turbopack and Webpack. Component styles, including scoped styles and CSS Modules, can use Next's native CSS pipeline and are rendered for Server Components before any client JavaScript. Add optional native React Fast Refresh support for compatible component edits. Default Webpack loader behavior outside this setup is unchanged.

### Patch Changes

- cf645ae: Add camelCase aliases for dashed CSS Module class names while preserving their original keys. Keep the consumer packages aligned with the compiler so editor suggestions match the runtime module bindings.
- 67e25fa: Handle apostrophes in templates, callback prop types and CSS Module asset paths more reliably. Preserve literal dollar signs when inlining styles in the Webpack loader.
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
