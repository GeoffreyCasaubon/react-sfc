import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Style = "module" | "scoped" | "none";
type Script = "setup" | "full";
interface NewOptions {
  style?: Style;
  script?: Script;
}
interface ProjectConfig extends NewOptions {
  sourceDir: string[];
  componentsDir: string[];
  pagesDir: string[];
}

const STYLES = ["module", "scoped", "none"] as const;
const SCRIPTS = ["setup", "full"] as const;
const PATH_PART = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;
const COMPONENT_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
const CONFIG = ".rsfcrc.json";

function pick<T extends string>(value: unknown, choices: readonly T[], name: string): T {
  if (typeof value !== "string" || !choices.some(choice => choice === value)) {
    throw new Error(`${name} must be ${choices.join(", ")}.`);
  }
  return value as T;
}

function segments(value: unknown, option: string, allowRoot = false): string[] {
  if (allowRoot && value === ".") return [];
  if (typeof value !== "string") throw new Error(`${option} must be a relative path.`);
  const parts = value.split("/");
  if (!parts.every(part => PATH_PART.test(part))) {
    throw new Error(`${option} must be a relative path using names and forward slashes, without '..'.`);
  }
  return parts;
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error ? String(error.code) : undefined;
}

function readConfig(root: string): ProjectConfig {
  let data: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(readFileSync(join(root, CONFIG), "utf8"));
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${CONFIG} must contain a JSON object.`);
    }
    data = value as Record<string, unknown>;
  } catch (error) {
    if (errorCode(error) !== "ENOENT") {
      if (error instanceof SyntaxError) throw new Error(`Invalid JSON in ${CONFIG}: ${error.message}`);
      throw error;
    }
  }
  return {
    sourceDir: segments(data.sourceDir ?? "src", "sourceDir", true),
    componentsDir: segments(data.componentsDir ?? "components", "componentsDir", true),
    pagesDir: segments(data.pagesDir ?? "pages", "pagesDir", true),
    style: pick(data.style ?? "module", STYLES, "style"),
    script: pick(data.script ?? "setup", SCRIPTS, "script"),
  };
}

function ensureDirectories(root: string, parts: string[]): string {
  let current = root;
  for (const part of parts) {
    current = join(current, part);
    try {
      mkdirSync(current);
    } catch (error) {
      if (errorCode(error) !== "EEXIST" || !lstatSync(current).isDirectory()) {
        if (errorCode(error) === "EEXIST") throw new Error(`Not a normal directory: ${current}`);
        throw error;
      }
    }
  }
  return current;
}

function template(name: string, style: Style, script: Script): string {
  const className = style === "module" ? " className={styles.root}" : style === "scoped" ? ' className="root"' : "";
  const tag = `<div${className}>{label}</div>`;
  const label = `const label = ${JSON.stringify(name)};`;
  // Full script owns its JSX; adding a template would emit a second default export.
  const blocks = script === "full"
    ? ['<script lang="ts">', label, `export default function ${name}() {`, `  return ${tag};`, "}", "</script>"]
    : ['<script setup lang="ts">', label, "</script>", "", "<template>", `  ${tag}`, "</template>"];
  if (style !== "none") blocks.push("", `<style ${style}>`, ".root {", "  display: block;", "}", "</style>");
  return blocks.join("\n") + "\n";
}

export function createComponent(projectDir: string, input: string, options: NewOptions = {}): string {
  const root = realpathSync(projectDir);
  const config = readConfig(root);
  const inputParts = segments(input.replace(/\.rsfc$/, ""), "Component name");
  const fileName = inputParts.pop()!;
  if (!COMPONENT_NAME.test(fileName)) throw new Error("Component names must start with a letter.");
  const name = fileName.split(/[-_]+/).filter(Boolean)
    .map(part => part[0]!.toUpperCase() + part.slice(1)).join("");
  const folder = inputParts.length
    ? inputParts
    : /^[A-Z]/.test(fileName) ? config.componentsDir : config.pagesDir;
  const parts = [...config.sourceDir, ...folder];
  const css = options.style ?? config.style ?? "module";
  const script = options.script ?? config.script ?? "setup";
  const output = join(ensureDirectories(root, parts), fileName + ".rsfc");
  try {
    writeFileSync(output, template(name, css, script), { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (errorCode(error) === "EEXIST") throw new Error(`File already exists: ${join(...parts, fileName + ".rsfc")}`);
    throw error;
  }
  return join(...parts, fileName + ".rsfc");
}

export function parseNewArgs(args: string[]): { name: string; options: NewOptions } {
  let name: string | undefined;
  const options: NewOptions = {};
  for (let i = 0; i < args.length; ++i) {
    const arg = args[i]!;
    const [flag, assigned] = arg.split("=", 2);
    if (flag === "--style" || flag === "--script") {
      const value = assigned ?? args[++i];
      if (flag === "--style") {
        if (options.style !== undefined) throw new Error("Pass --style only once.");
        options.style = pick(value, STYLES, "--style");
      } else {
        if (options.script !== undefined) throw new Error("Pass --script only once.");
        options.script = pick(value, SCRIPTS, "--script");
      }
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      if (name !== undefined) throw new Error("Expected just one component name.");
      name = arg;
    }
  }
  if (name === undefined) throw new Error("Missing component name. Run \"rsfc new --help\" for usage.");
  return { name, options };
}
