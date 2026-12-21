import { describe, expect, it } from "vitest";
import { scopeCss, transformModuleClasses } from "./styles.js";

describe("CSS selector transforms", () => {
  it("does not split commas inside attributes or functional pseudo-classes", () => {
    const css = '.card[data-label="a,b"], .card:is(.featured, .selected) { color: red; }';
    expect(scopeCss(css, "[data-rsfc]")).toBe(
      '.card[data-label="a,b"][data-rsfc], .card:is(.featured, .selected)[data-rsfc] { color: red; }',
    );
  });

  it("scopes the subject before pseudo-elements and preserves comma whitespace", () => {
    const css = ".grid > .card::before , .card:hover { color: red; }";
    expect(scopeCss(css, "[data-rsfc]")).toBe(
      ".grid > .card[data-rsfc]::before , .card:hover[data-rsfc] { color: red; }",
    );
    expect(scopeCss(".a , .b {}", "[data-rsfc]")).toBe(".a[data-rsfc] , .b[data-rsfc] {}");
  });

  it("walks layer and media rules but leaves animation steps alone", () => {
    const css = '@layer ui { @media (hover: hover) { .card { background: url("./a,b.svg"); } } }\n' +
      '@-webkit-keyframes pulse { from, 50% { opacity: 0; } to { opacity: 1; } }';
    expect(scopeCss(css, "[data-rsfc]")).toBe(
      '@layer ui { @media (hover: hover) { .card[data-rsfc] { background: url("./a,b.svg"); } } }\n' +
      '@-webkit-keyframes pulse { from, 50% { opacity: 0; } to { opacity: 1; } }',
    );
  });

  it("hashes only class nodes, including escaped classes and functional pseudo-classes", () => {
    const css = '.card:is(.featured, .selected)[data-label=".keep,a"], .one\\.two ' +
      '{ background: url("./logo.svg"); --text: ".literal"; } /* .comment */';
    const result = transformModuleClasses(css, "fixture");
    expect(result.css).toBe(
      '.card_fixture:is(.featured_fixture, .selected_fixture)[data-label=".keep,a"], .one\\.two_fixture ' +
      '{ background: url("./logo.svg"); --text: ".literal"; } /* .comment */',
    );
    expect(result.classMap).toEqual({
      card: "card_fixture", featured: "featured_fixture", selected: "selected_fixture",
      "one.two": "one.two_fixture",
    });
  });

  it("leaves incomplete CSS to downstream diagnostics and retains raw preprocessor support", () => {
    expect(scopeCss(".unfinished {", "[data-rsfc]")).toBe(".unfinished {");
    const scss = '.card { color: $ink; }';
    expect(scopeCss(scss, "[data-rsfc]", "scss")).toBe(".card[data-rsfc] { color: $ink; }");
    const stylus = '.card\n  background url("./logo.svg")';
    expect(transformModuleClasses(stylus, "fixture", "stylus").css)
      .toBe('.card_fixture\n  background url("./logo.svg")');
  });
});
