import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { lint } from "./lint.js";

it("maps real Oxlint diagnostics to authored inline blocks after Unicode", () => {
  const directory = mkdtempSync(join(tmpdir(), "rsfc-oxlint-"));
  try {
    const file = join(directory, "Card.rsfc");
    const config = join(directory, ".oxlintrc.json");
    const script = '<script setup>const text = "🦊"; debugger;</script>';
    const template = '<template><button onClick={() => alert(text)}>Open</button></template>';
    writeFileSync(file, [script, template, "<style>.x { color: red; }</style>"].join("\n"));
    writeFileSync(config, JSON.stringify({ rules: { "no-debugger": "error", "no-alert": "error", "no-unused-vars": "off" } }));
    const diagnostics = lint(file, config);
    expect(diagnostics).toHaveLength(2);
    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ line: 1, column: script.indexOf("debugger") + 1, code: "eslint(no-debugger)", severity: "error" }),
      expect.objectContaining({ line: 2, column: template.indexOf("alert") + 1, code: "eslint(no-alert)", severity: "error" }),
    ]));
    expect(lint(file)).toEqual(diagnostics);
    expect(readdirSync(directory).sort()).toEqual([".oxlintrc.json", "Card.rsfc"]);
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
});
