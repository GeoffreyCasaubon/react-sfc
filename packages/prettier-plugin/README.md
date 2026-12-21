# Prettier for RSFC

Install Prettier 3 with the RSFC plugin:

```sh
npm install -D prettier @g-casau/rsfc-prettier-plugin
```

Add to your Prettier configuration:

```json
{ "plugins": ["@g-casau/rsfc-prettier-plugin"] }
```

Then run `npx prettier --write "**/*.rsfc"` or `npx prettier --check "**/*.rsfc"`.

The plugin formats the bodies of script, script setup and clientScript blocks
(JavaScript/TypeScript), template blocks (JSX/TSX expressions), and CSS, SCSS
and Less style blocks. It preserves opening tags, docs, custom blocks and
unsupported languages. If a recognized block cannot be parsed, it leaves the
file alone. Use whole-document formatting rather than Format Selection.

## Format on save in VS Code

Install the RSFC and **Prettier – Code formatter** extensions. Use the Prettier
configuration above and opt in with these workspace settings:

```json
{
  "prettier.documentSelectors": ["**/*.rsfc"],
  "[rsfc]": {
    "editor.defaultFormatter": "esbenp.prettier-vscode",
    "editor.formatOnSave": true
  }
}
```

These settings only select the RSFC formatter; they do not change your other
languages' format-on-save preferences.
