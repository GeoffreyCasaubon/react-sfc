# @g-casau/rsfc-cli

CLI for React Single File Components — scaffold components, compile `.rsfc` files to standalone JavaScript or inspect their parsed structure.

## Installation

```bash
npm install -g @g-casau/rsfc-cli
# or use without installing:
npx @g-casau/rsfc-cli <command>
```

## Commands

### `rsfc compile`

Compiles an `.rsfc` file to a standalone JavaScript module. Styles are inlined as DOM-injection IIFEs (SSR-safe).

```bash
rsfc compile src/App.rsfc
rsfc compile src/App.rsfc -o dist/App.js
```

CSS preprocessors (`sass`, `less`, `stylus`) are used automatically when installed. If a preprocessor is missing, the raw source is injected as-is.

### `rsfc parse`

Parses an `.rsfc` file and prints the descriptor as JSON. Useful for debugging, tooling, or documentation pipelines.

```bash
rsfc parse src/App.rsfc
rsfc parse src/App.rsfc | jq '.styles'
rsfc parse src/App.rsfc -o descriptor.json
```

### `rsfc new`

Generate a component from the project root:

```bash
rsfc new Button                         # src/components/Button.rsfc
rsfc new about --style scoped           # src/pages/about.rsfc
rsfc new pages/About --script full --style none
```

Bare PascalCase names go to `src/components`; lowercase names go to `src/pages`.
A path like `pages/About` is relative to the source directory. The CLI will not
replace an existing file. Use `--style module|scoped|none` and
`--script setup|full` to choose the template for one invocation.

Set project defaults in an optional `.rsfcrc.json` at the project root:

```json
{
  "sourceDir": "src",
  "componentsDir": "components",
  "pagesDir": "pages",
  "style": "module",
  "script": "setup"
}
```

The folder settings are relative; `componentsDir` and `pagesDir` are relative to
`sourceDir`. Flags override configuration. A full-script component owns its
JSX in the `<script>` block and does not use a separate `<template>`.

## Options

| Option | Description |
|---|---|
| `-o, --out <file>` | Write output to a file instead of stdout |
| `--version` | Print the version number |
| `--help` | Print help |

## Examples

```bash
# Compile and pipe into a bundler
rsfc compile src/Widget.rsfc | esbuild --bundle --outfile=dist/widget.js

# Inspect all style blocks
rsfc parse src/App.rsfc | jq '.styles[].content'

# Batch compile
for f in src/components/*.rsfc; do
  rsfc compile "$f" -o "dist/$(basename "$f" .rsfc).js"
done
```

## Programmatic API

The CLI also exports a programmatic API:

```ts
import { compileFile, parseFile } from "@g-casau/rsfc-cli";

// Compile to JS string
const js = await compileFile("src/App.rsfc");

// Get the parsed descriptor
const descriptor = parseFile("src/App.rsfc");
```

## License

MIT
