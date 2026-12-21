import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileFile, parseFile } from "./compile.js";
import { createComponent, parseNewArgs } from "./new.js";

describe("rsfc new", () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), "rsfc-new-test-")); });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it("scaffolds a PascalCase component that parses and compiles", async () => {
    const file = createComponent(root, "Button");
    expect(file).toBe(join("src", "components", "Button.rsfc"));
    const descriptor = parseFile(join(root, file));
    expect(descriptor.errors).toEqual([]);
    expect(descriptor.scriptSetup?.lang).toBe("ts");
    expect(descriptor.template?.content).toContain("styles.root");
    expect(descriptor.styles[0]?.attrs.module).toBe(true);
    expect(await compileFile(join(root, file))).toContain("Button");
  });

  it("infers page and explicit subdirectory paths without doubling the suffix", () => {
    expect(createComponent(root, "about")).toBe(join("src", "pages", "about.rsfc"));
    expect(createComponent(root, "pages/Nested/About.rsfc")).toBe(join("src", "pages", "Nested", "About.rsfc"));
  });

  it("supports scoped styles and no-style full scripts", async () => {
    const scoped = parseFile(join(root, createComponent(root, "Scoped", { style: "scoped" })));
    expect(scoped.styles[0]?.attrs.scoped).toBe(true);
    expect(scoped.template?.content).toContain('className="root"');
    const path = join(root, createComponent(root, "ideas/my-card", { style: "none", script: "full" }));
    const full = parseFile(path);
    expect(full.errors).toHaveLength(0);
    expect(full.script?.content).toContain("function MyCard()");
    expect(full.template).toBeNull();
    expect(full.styles).toEqual([]);
    expect(await compileFile(path)).toMatch(/MyCard as default|export default function MyCard/);
  });

  it("uses project defaults and honors explicit flag overrides", () => {
    writeFileSync(join(root, ".rsfcrc.json"), JSON.stringify({
      sourceDir: "app", componentsDir: "ui/shared", pagesDir: "routes", script: "full", style: "none",
    }));
    const file = createComponent(root, "Signal", { style: "module" });
    expect(file).toBe(join("app", "ui", "shared", "Signal.rsfc"));
    const descriptor = parseFile(join(root, file));
    expect(descriptor.script).not.toBeNull();
    expect(descriptor.styles[0]?.attrs.module).toBe(true);
    expect(createComponent(root, "welcome")).toBe(join("app", "routes", "welcome.rsfc"));
  });

  it("refuses to overwrite an existing file", () => {
    const file = createComponent(root, "Button");
    const path = join(root, file);
    writeFileSync(path, "keep me");
    expect(() => createComponent(root, "Button", { style: "none" })).toThrow(/already exists/i);
    expect(readFileSync(path, "utf8")).toBe("keep me");
  });

  it("rejects unsupported names and config paths before writing", () => {
    for (const name of ["../Button", "/Button", "src//Button", "src/1Button", "nested\\Button"]) {
      expect(() => createComponent(root, name)).toThrow();
    }
    writeFileSync(join(root, ".rsfcrc.json"), '{"sourceDir":"../elsewhere"}');
    expect(() => createComponent(root, "Safe")).toThrow(/relative path/);
    expect(existsSync(join(root, "src"))).toBe(false);
  });

  it("does not follow an existing directory symlink", () => {
    const outside = mkdtempSync(join(tmpdir(), "rsfc-new-outside-"));
    try {
      symlinkSync(outside, join(root, "src"), "dir");
      expect(() => createComponent(root, "Safe")).toThrow(/Not a normal directory/);
      expect(existsSync(join(outside, "components"))).toBe(false);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("rejects unknown, duplicate, and malformed options", () => {
    expect(parseNewArgs(["--style=scoped", "Button", "--script", "full"])).toEqual({
      name: "Button", options: { style: "scoped", script: "full" },
    });
    expect(() => parseNewArgs(["Button", "--style", "wrong"])).toThrow(/--style must/);
    expect(() => parseNewArgs(["Button", "--style", "none", "--style", "scoped"])).toThrow(/only once/);
    expect(() => parseNewArgs(["Button", "--script"])).toThrow(/--script must/);
    expect(() => parseNewArgs(["Button", "--out", "other"])).toThrow(/Unknown option/);
  });
});
