# Changelog

## 0.3.0

### Minor Changes

- 67e25fa: Improve editor diagnostics and block completions, CSS Module completions, hover and same-file definition navigation, and package the full fallback TypeScript SDK. Resolve relative `.rsfc` imports to the real authored file and recognize function types in `defineProps`.

### Patch Changes

- Updated dependencies [cf645ae]
- Updated dependencies [67e25fa]
- Updated dependencies [67e25fa]
  - @g-casau/rsfc-core@1.2.0
  - @g-casau/rsfc-typescript-plugin@1.1.1

## 0.1.0

- Initial release
- Syntax highlighting with embedded languages (TSX, TS, CSS, SCSS, Less, Markdown)
- Language Server with diagnostics, hover, document symbols, and completion
- TypeScript plugin integration via `@g-casau/rsfc-typescript-plugin`
- Snippets for all RSFC block types
