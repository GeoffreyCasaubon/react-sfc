import { describe, it, expect } from "vitest";
import { parse } from "./parser.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function src(...lines: string[]): string {
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Empty / trivial inputs
// ---------------------------------------------------------------------------

describe("empty file", () => {
  it("returns an empty descriptor with no errors", () => {
    const result = parse("", { filename: "test.rsfc" });
    expect(result.filename).toBe("test.rsfc");
    expect(result.source).toBe("");
    expect(result.script).toBeNull();
    expect(result.clientScript).toBeNull();
    expect(result.template).toBeNull();
    expect(result.styles).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });

  it("returns empty descriptor for whitespace-only file", () => {
    const result = parse("   \n\n  ", { filename: "blank.rsfc" });
    expect(result.script).toBeNull();
    expect(result.errors).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Single block — kind
// ---------------------------------------------------------------------------

describe("single block", () => {
  it("parses a <script> block", () => {
    const source = src("<script>", "export default {}", "</script>");
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.script).not.toBeNull();
    expect(result.script?.kind).toBe("script");
    expect(result.script?.content).toBe("\nexport default {}\n");
    expect(result.errors).toHaveLength(0);
  });

  it("parses a <clientScript> block", () => {
    const source = src(
      "<clientScript>",
      'import { useState } from "react"',
      "</clientScript>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.clientScript).not.toBeNull();
    expect(result.clientScript?.kind).toBe("clientScript");
    expect(result.clientScript?.content).toContain("useState");
  });

  it("parses a <template> block", () => {
    const source = src("<template>", "<div>Hello</div>", "</template>");
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.template).not.toBeNull();
    expect(result.template?.kind).toBe("template");
    expect(result.template?.content).toBe("\n<div>Hello</div>\n");
  });

  it("parses a <style> block", () => {
    const source = src("<style>", ".foo { color: red; }", "</style>");
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.styles).toHaveLength(1);
    expect(result.styles[0]?.kind).toBe("style");
    expect(result.styles[0]?.content).toBe("\n.foo { color: red; }\n");
  });
});

// ---------------------------------------------------------------------------
// Attributes — lang, scoped, arbitrary
// ---------------------------------------------------------------------------

describe("attributes", () => {
  it("parses lang attribute on <script>", () => {
    const source = '<script lang="ts">\nconst x: number = 1\n</script>';
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.script?.lang).toBe("ts");
    expect(result.script?.attrs).not.toHaveProperty("lang");
  });

  it("parses lang attribute with single quotes", () => {
    const source = "<script lang='tsx'>\nconst x = 1\n</script>";
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.script?.lang).toBe("tsx");
  });

  it("parses scoped as a boolean attribute on <style>", () => {
    const source = "<style scoped>\n.foo {}\n</style>";
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.styles[0]?.attrs["scoped"]).toBe(true);
    expect(result.styles[0]?.lang).toBeUndefined();
  });

  it("parses both lang and scoped on <style>", () => {
    const source = '<style lang="scss" scoped>\n.foo {}\n</style>';
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.styles[0]?.lang).toBe("scss");
    expect(result.styles[0]?.attrs["scoped"]).toBe(true);
    expect(result.styles[0]?.attrs).not.toHaveProperty("lang");
  });

  it("parses multiple arbitrary attributes", () => {
    const source = '<script module="esm" data-src="./foo">\n</script>';
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.script?.attrs["module"]).toBe("esm");
    expect(result.script?.attrs["data-src"]).toBe("./foo");
  });

  it("does not set lang when absent", () => {
    const source = "<script>\nconst x = 1\n</script>";
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.script?.lang).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Multiple blocks
// ---------------------------------------------------------------------------

describe("multiple blocks", () => {
  it("parses all four block types together", () => {
    const source = src(
      "<script>",
      "export default {}",
      "</script>",
      "<clientScript>",
      "// client",
      "</clientScript>",
      "<template>",
      "<div />",
      "</template>",
      "<style>",
      ".foo {}",
      "</style>"
    );
    const result = parse(source, { filename: "full.rsfc" });

    expect(result.script).not.toBeNull();
    expect(result.clientScript).not.toBeNull();
    expect(result.template).not.toBeNull();
    expect(result.styles).toHaveLength(1);
    expect(result.errors).toHaveLength(0);
  });

  it("collects multiple <style> blocks in source order", () => {
    const source = src(
      "<style>",
      ".base {}",
      "</style>",
      '<style lang="scss">',
      ".theme {}",
      "</style>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.styles).toHaveLength(2);
    expect(result.styles[0]?.content).toContain(".base");
    expect(result.styles[1]?.content).toContain(".theme");
    expect(result.styles[1]?.lang).toBe("scss");
  });
});

// ---------------------------------------------------------------------------
// SourceLocation tracking
// ---------------------------------------------------------------------------

describe("SourceLocation (loc)", () => {
  it("block on the first line has loc.start.line === 0", () => {
    // <script> ends at offset 8; content starts immediately after on line 0
    const source = "<script>\ncode\n</script>";
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.script?.loc.start.line).toBe(0);
    expect(result.script?.loc.start.offset).toBe(8); // right after '>'
    expect(result.script?.loc.start.column).toBe(8);
  });

  it("loc.start.line reflects newlines before the content", () => {
    const source = src(
      "// preamble line 0",
      "// preamble line 1",
      "<script>",
      "code",
      "</script>"
    );
    const result = parse(source, { filename: "a.rsfc" });
    // Two preamble lines → <script> is on line 2; content starts on line 2
    expect(result.script?.loc.start.line).toBe(2);
  });

  it("loc.end points to the exclusive end (first char of closing tag)", () => {
    // source: "<script>\ncode\n</script>"
    // offsets: 0-7=<script>, 8=\n, 9-12=code, 13=\n, 14=<(</script>)
    // content = slice(8, 14) = "\ncode\n"
    // loc.end is at offset 14: after the second \n → line 2, column 0
    const source = "<script>\ncode\n</script>";
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.script?.loc.end.offset).toBe(14);
    expect(result.script?.loc.end.line).toBe(2);
    expect(result.script?.loc.end.column).toBe(0);
  });

  it("second block has higher loc.start.line than first", () => {
    const source = src(
      "<script>",
      "code",
      "</script>",
      "<style>",
      ".foo {}",
      "</style>"
    );
    const result = parse(source, { filename: "a.rsfc" });
    const scriptLine = result.script?.loc.start.line ?? -1;
    const styleLine = result.styles[0]?.loc.start.line ?? -1;
    expect(styleLine).toBeGreaterThan(scriptLine);
  });

  it("loc.start.column is 0 when block starts at beginning of its line", () => {
    const source = src("", "<script>", "code", "</script>");
    //                   ^line 0 empty, <script> at start of line 1
    const result = parse(source, { filename: "a.rsfc" });
    // content starts right after '>' on line 1, column 8 (length of '<script>')
    expect(result.script?.loc.start.line).toBe(1);
    expect(result.script?.loc.start.column).toBe(8);
  });

  it("error loc points to the offending opening tag", () => {
    const source = "<script>\nno closing tag";
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.errors[0]?.loc.start.line).toBe(0);
    expect(result.errors[0]?.loc.start.offset).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Template with nested HTML tags
// ---------------------------------------------------------------------------

describe("template with nested content", () => {
  it("does not interpret nested <div> as a block", () => {
    const source = src(
      "<template>",
      "<div><p>nested</p></div>",
      "</template>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.template).not.toBeNull();
    expect(result.template?.content).toContain("<div>");
    expect(result.errors).toHaveLength(0);
  });

  it("handles JSX-style template content", () => {
    const source = src(
      "<template>",
      "<>{items.map(i => <Item key={i.id} />)}</>",
      "</template>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.template?.content).toContain("items.map");
  });

  it("keeps apostrophes in JSX text, including JSX nested in an expression", () => {
    const content = "<><p>It's ready</p>{ready && <strong>You're set</strong>}</>";
    const result = parse("<template>" + content + "</template>", { filename: "a.rsfc" });

    expect(result.template?.content).toBe(content);
    expect(result.errors).toEqual([]);
  });

  it("ignores closing-tag text inside a JSX attribute or expression", () => {
    const content = "<p title=\"</template>\">{label || '</template>'}</p>";
    const result = parse("<template>" + content + "</template>", { filename: "a.rsfc" });

    expect(result.template?.content).toBe(content);
    expect(result.errors).toEqual([]);
  });

  it("keeps JSX text and ignores fake closing tags in script comments", () => {
    const content = src(
      "// This is Bob's comment: </script>",
      "/* Don't end the script at </script> either. */",
      "const view = <span>Don't close yet</span>;",
      "const literal = '</script>';"
    );
    const result = parse("<script setup>" + content + "</script>", { filename: "a.rsfc" });

    expect(result.scriptSetup?.content).toBe(content);
    expect(result.errors).toEqual([]);
  });

  it("accepts the only script boundary after a trailing line comment", () => {
    const content = "export const n = 1; // Bob's note";
    const result = parse("<script>" + content + "</script>\n<template><p>{n}</p></template>",
      { filename: "a.rsfc" });

    expect(result.script?.content).toBe(content);
    expect(result.template?.content).toBe("<p>{n}</p>");
    expect(result.errors).toEqual([]);
  });

  it("does not mistake slashes inside a regex character class for a comment", () => {
    const content = "const r = /[//']/; export { r };";
    const result = parse("<script>" + content + "</script>", { filename: "a.rsfc" });

    expect(result.script?.content).toBe(content);
    expect(result.errors).toEqual([]);
  });

  it("does not treat nested <style> inside template as a top-level style block", () => {
    const source = src(
      "<template>",
      "<style>.nested {}</style>",
      "</template>",
      "<style>",
      ".actual {}",
      "</style>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    // Only the top-level <style> block — not the one inside <template>
    expect(result.styles).toHaveLength(1);
    expect(result.styles[0]?.content).toContain(".actual");
  });
});

// ---------------------------------------------------------------------------
// Error cases
// ---------------------------------------------------------------------------

describe("error cases", () => {
  it("reports an error for a duplicate <script> block and keeps the first", () => {
    const source = src(
      "<script>",
      "first",
      "</script>",
      "<script>",
      "second",
      "</script>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(/[Dd]uplicate.*script/);
    expect(result.script?.content).toContain("first");
  });

  it("reports an error for a duplicate <template> block and keeps the first", () => {
    const source = src(
      "<template>",
      "<div>first</div>",
      "</template>",
      "<template>",
      "<div>second</div>",
      "</template>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(/[Dd]uplicate.*template/);
    expect(result.template?.content).toContain("first");
  });

  it("reports an error for a duplicate <clientScript> block", () => {
    const source = src(
      "<clientScript>a</clientScript>",
      "<clientScript>b</clientScript>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.errors).toHaveLength(1);
    expect(result.clientScript?.content).toBe("a");
  });

  it("reports an error for a missing closing tag", () => {
    const source = "<script>\nno closing tag";
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(/closing tag.*script/i);
    expect(result.script).toBeNull();
  });

  it("does not report a missing closing tag for self-closing JSX during recovery", () => {
    const result = parse("<template><div />", { filename: "a.rsfc" });
    expect(result.errors.map(error => error.message)).toEqual(["Missing closing tag </template>"]);
  });

  it("continues parsing after a missing closing tag error", () => {
    const source = src(
      "<script>",
      "no close",
      "<style>",
      ".foo {}",
      "</style>"
    );
    const result = parse(source, { filename: "a.rsfc" });

    expect(result.styles).toHaveLength(1);
    expect(result.errors.some((e) => e.message.match(/script/))).toBe(true);
  });

  it("does not throw on malformed input — returns errors array", () => {
    expect(() =>
      parse("<<<garbage>>>", { filename: "bad.rsfc" })
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// <script setup>
// ---------------------------------------------------------------------------

describe("<script setup>", () => {
  it("parses into scriptSetup, not script", () => {
    const source = "<script setup>\nconst x = 1\n</script>";
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.scriptSetup).not.toBeNull();
    expect(result.script).toBeNull();
    expect(result.scriptSetup?.content).toContain("const x = 1");
  });

  it("sets attrs.setup on the scriptSetup block", () => {
    const source = "<script setup>\n</script>";
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.scriptSetup?.attrs).toHaveProperty("setup");
  });

  it("supports lang attribute alongside setup", () => {
    const source = '<script setup lang="ts">\nconst x: number = 1\n</script>';
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.scriptSetup?.lang).toBe("ts");
    expect(result.scriptSetup?.attrs).toHaveProperty("setup");
  });

  it("allows <script> and <script setup> to coexist", () => {
    const source = src(
      "<script>export const API_URL = '/api'</script>",
      "<script setup>const x = 1</script>"
    );
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.script).not.toBeNull();
    expect(result.scriptSetup).not.toBeNull();
    expect(result.errors).toHaveLength(0);
  });

  it("reports an error for duplicate <script setup> and keeps the first", () => {
    const source = src(
      "<script setup>first</script>",
      "<script setup>second</script>"
    );
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(/[Dd]uplicate.*script setup/i);
    expect(result.scriptSetup?.content).toBe("first");
  });

  it("returns scriptSetup: null for files without <script setup>", () => {
    const result = parse("<script>x</script>", { filename: "a.rsfc" });
    expect(result.scriptSetup).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// <docs> block
// ---------------------------------------------------------------------------

describe("<docs> block", () => {
  it("captures docs content in descriptor.docs", () => {
    const result = parse("<docs># My Component\nA description.</docs>", { filename: "a.rsfc" });
    expect(result.docs).not.toBeNull();
    expect(result.docs?.kind).toBe("docs");
    expect(result.docs?.content).toContain("My Component");
  });

  it("docs block does not generate errors for normal use", () => {
    const result = parse("<docs>Some docs</docs>", { filename: "a.rsfc" });
    expect(result.errors).toHaveLength(0);
  });

  it("duplicate <docs> blocks generate an error, first wins", () => {
    const source = src("<docs>first</docs>", "<docs>second</docs>");
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toMatch(/[Dd]uplicate.*docs/i);
    expect(result.docs?.content).toBe("first");
  });

  it("docs block coexists with other blocks", () => {
    const source = src(
      "<script>export const x = 1</script>",
      "<docs># Docs</docs>",
      "<template><div/></template>"
    );
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.script).not.toBeNull();
    expect(result.docs).not.toBeNull();
    expect(result.template).not.toBeNull();
    expect(result.errors).toHaveLength(0);
  });

  it("docs: null when no <docs> block present", () => {
    const result = parse("<script>x</script>", { filename: "a.rsfc" });
    expect(result.docs).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Custom blocks
// ---------------------------------------------------------------------------

describe("custom blocks", () => {
  it("captures unrecognized block in customBlocks array", () => {
    const result = parse("<graphql>{ user { id } }</graphql>", { filename: "a.rsfc" });
    expect(result.customBlocks).toHaveLength(1);
    expect(result.customBlocks[0]?.tag).toBe("graphql");
    expect(result.customBlocks[0]?.kind).toBe("custom");
  });

  it("custom block content is accessible", () => {
    const result = parse("<i18n>{ en: 'Hello' }</i18n>", { filename: "a.rsfc" });
    expect(result.customBlocks[0]?.content).toBe("{ en: 'Hello' }");
  });

  it("multiple custom blocks are captured in source order", () => {
    const source = src(
      "<graphql>query A {}</graphql>",
      "<i18n>{ en: 'Hi' }</i18n>"
    );
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.customBlocks).toHaveLength(2);
    expect(result.customBlocks[0]?.tag).toBe("graphql");
    expect(result.customBlocks[1]?.tag).toBe("i18n");
  });

  it("custom block lang attribute is accessible", () => {
    const result = parse('<story lang="jsx">const s = {}</story>', { filename: "a.rsfc" });
    expect(result.customBlocks[0]?.lang).toBe("jsx");
  });

  it("multiple custom blocks with the same tag are all captured (no duplicate error)", () => {
    const source = src("<graphql>query A {}</graphql>", "<graphql>query B {}</graphql>");
    const result = parse(source, { filename: "a.rsfc" });
    expect(result.customBlocks).toHaveLength(2);
    expect(result.errors).toHaveLength(0);
  });

  it("customBlocks is empty when no custom blocks are present", () => {
    const result = parse("<script>x</script>", { filename: "a.rsfc" });
    expect(result.customBlocks).toHaveLength(0);
  });
});
