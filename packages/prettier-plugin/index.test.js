import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import prettier from "prettier";
import * as plugin from "./index.js";

const source = [
  '<script setup lang="ts">const label:string="Hi"</script>',
  '<template><button  data-x="x">{label}</button></template>',
  '<style module>.box{color:red}</style>',
  '<style lang="scss">$x:red;.box{color:$x}</style>',
  '<docs>  Preserve   this.</docs>',
  '<i18n>{"raw":  "keep"}</i18n>',
  "",
].join("\n");
const options = { filepath: "fixture.rsfc", plugins: [plugin], singleQuote: true };

test("formats supported blocks and preserves authored tags and other blocks", async () => {
  const result = await prettier.format(source, options);
  assert.match(result, /<script setup lang="ts">\nconst label: string = 'Hi';\n<\/script>/);
  assert.match(result, /<template>\n<button data-x="x">\{label\}<\/button>\n<\/template>/);
  assert.match(result, /<style module>\n\.box \{\n  color: red;\n\}\n<\/style>/);
  assert.match(result, /<style lang="scss">\n\$x: red;\n\.box \{\n  color: \$x;\n\}\n<\/style>/);
  assert.ok(result.includes('<docs>  Preserve   this.</docs>'));
  assert.ok(result.includes('<i18n>{"raw":  "keep"}</i18n>'));
  assert.equal(await prettier.format(result, options), result);
});

test("returns malformed outer and inner blocks untouched", async () => {
  for (const invalid of [
    '<script>const x=1</script>\n<template><p />\n',
    '<script>const x=1</script>\n<template><p title= /></template>\n',
    '<script>const x=</script>\n<style>.x{color:red}</style>\n',
  ]) {
    assert.equal(await prettier.format(invalid, options), invalid);
  }
});

test("preserves unsupported languages and formats plain browser-only JS", async () => {
  const input = '<clientScript lang="js">globalThis.foo={a:1}</clientScript>\n<style lang="stylus">.x\n color  red</style>\n';
  const result = await prettier.format(input, options);
  assert.match(result, /<clientScript lang="js">\nglobalThis\.foo = \{ a: 1 \};\n<\/clientScript>/);
  assert.ok(result.includes('<style lang="stylus">.x\n color  red</style>'));
});

test("loads from the package entry in the actual Prettier CLI", () => {
  const require = createRequire(import.meta.url);
  const cli = join(dirname(require.resolve("prettier/package.json")), "bin", "prettier.cjs");
  const entry = fileURLToPath(new URL("./index.js", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "--plugin", entry, "--stdin-filepath", "fixture.rsfc"], {
    input: '<template><p  data-x="ok">Hi</p></template>\n\n\n<i18n>{ "a":   1 }</i18n>\n',
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '<template>\n<p data-x="ok">Hi</p>\n</template>\n\n\n<i18n>{ "a":   1 }</i18n>\n');
  const repeated = spawnSync(process.execPath, [cli, "--plugin", entry, "--stdin-filepath", "fixture.rsfc"], {
    input: result.stdout,
    encoding: "utf8",
  });
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.equal(repeated.stdout, result.stdout);
});
