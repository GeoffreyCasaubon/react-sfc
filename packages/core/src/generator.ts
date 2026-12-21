import { scopeCss, transformModuleClasses } from "./styles.js";
import type {
  CssModuleClassLocation,
  GeneratedOutput,
  RawSourceMap,
  RsfcDescriptor,
  StyleBlock,
  VirtualModule,
} from "./types.js";

export { scopeCss } from "./styles.js";

// ---------------------------------------------------------------------------
// VLQ / source map helpers
// ---------------------------------------------------------------------------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Encode a single signed integer as a VLQ base64 string. */
function vlq(n: number): string {
  // Signed VLQ: n >= 0 → n<<1, n < 0 → (-n<<1)|1
  let v = n >= 0 ? n << 1 : ((-n) << 1) | 1;
  let out = "";
  do {
    let digit = v & 0x1f;
    v >>>= 5;
    if (v > 0) digit |= 0x20;
    out += B64[digit];
  } while (v > 0);
  return out;
}

/**
 * Encode one source-mapped segment.
 * All four values are absolute; the encoder tracks and outputs deltas.
 * Returns the VLQ string for one segment within a mappings group.
 *
 * @param state   - mutable tracker of previous source position across all lines
 * @param genCol  - absolute generated column within the current line
 * @param srcLine - absolute source line
 * @param srcCol  - absolute source column
 */
interface MappingState {
  prevSrcLine: number;
  prevSrcCol: number;
}

function segment(
  state: MappingState,
  genCol: number,
  srcLine: number,
  srcCol: number,
): string {
  const dLine = srcLine - state.prevSrcLine;
  const dCol = srcCol - state.prevSrcCol;
  state.prevSrcLine = srcLine;
  state.prevSrcCol = srcCol;
  // genCol is always the first field; srcIdx=0 (single source file)
  return vlq(genCol) + vlq(0) + vlq(dLine) + vlq(dCol);
}

// ---------------------------------------------------------------------------
// Code + mapping builder
// ---------------------------------------------------------------------------

interface Builder {
  lines: string[];
  /** One mappings group per output line (segments joined by ",", or "" for boilerplate). */
  mappingEntries: string[];
  state: MappingState;
}

function makeBuilder(): Builder {
  return {
    lines: [],
    mappingEntries: [],
    state: { prevSrcLine: 0, prevSrcCol: 0 },
  };
}

/** Append a generated line with no source mapping (boilerplate). */
function pushBoilerplate(b: Builder, line: string): void {
  b.lines.push(line);
  b.mappingEntries.push("");
}

/**
 * Append a source line and emit one segment per non-whitespace token for
 * column-level accuracy.
 *
 * @param line       - full generated line (including any added indentation)
 * @param srcLine    - 0-based source line of the content
 * @param srcCol     - 0-based source column where the content begins (usually 0)
 * @param genColBase - generated column where content starts (added-indentation width)
 */
function pushMapped(
  b: Builder,
  line: string,
  srcLine: number,
  srcCol = 0,
  genColBase = 0,
): void {
  b.lines.push(line);

  // Walk the content portion of the line and emit a segment at every token start.
  // Since the content is a verbatim copy of the source (just shifted by genColBase),
  // token at generated column (genColBase + j) maps to source column (srcCol + j).
  const content = line.slice(genColBase);
  const segs: string[] = [];
  let prevGenColInLine = 0; // relative within this line (resets at each ';' separator)
  let inWord = false;

  for (let j = 0; j < content.length; j++) {
    const ch = content[j]!;
    const isWord = ch > " "; // faster than regex for ASCII

    if (isWord && !inWord) {
      const genCol = genColBase + j;
      const tokenSrcCol = srcCol + j;

      segs.push(segment(b.state, genCol - prevGenColInLine, srcLine, tokenSrcCol));
      prevGenColInLine = genCol;
    }
    inWord = isWord;
  }

  b.mappingEntries.push(segs.join(","));
}

// ---------------------------------------------------------------------------
// <script setup> — import hoisting + defineProps macro
// ---------------------------------------------------------------------------

interface SetupLine {
  text: string;
  srcLine: number;
}

/**
 * Extract `defineProps<TYPE>(destructuring)` from setup body lines.
 * Returns the props function parameter string and the body with the
 * defineProps call removed, or null when no call is found.
 *
 * Supports:
 *   const { foo, bar = 0 } = defineProps<{ foo: string; bar?: number }>()
 *   const props = defineProps<Props>()
 */
function extractDefineProps(lines: SetupLine[]): {
  propsArg: string;
  filteredLines: SetupLine[];
} | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.text.trim();
    const match = /^(?:const|let|var)\s+(\{[^}]*\}|\w+)\s*=\s*defineProps\s*</.exec(trimmed);
    if (!match) continue;

    const pattern = match[1]!;
    const ltIdx = trimmed.indexOf("defineProps") + "defineProps".length;

    // Count angle brackets to extract the full type argument, spanning multiple
    // lines when necessary (e.g. defineProps<{\n  x: string\n  y: number\n}>()).
    let depth = 0;
    let typeContent = "";
    let lastLineIdx = i;
    let found = false;

    scan: for (let li = i; li < lines.length; li++) {
      const scanText = li === i ? trimmed : (lines[li]?.text.trim() ?? "");
      const startJ = li === i ? ltIdx : 0;

      for (let j = startJ; j < scanText.length; j++) {
        const ch = scanText[j]!;
        if (ch === "<") {
          depth++;
          if (depth > 1) typeContent += ch; // nested generic, e.g. Array<string>
        } else if (ch === ">" && scanText[j - 1] !== "=") {
          depth--;
          if (depth === 0) {
            lastLineIdx = li;
            found = true;
            break scan;
          }
          typeContent += ch;
        } else if (depth >= 1) {
          typeContent += ch;
        }
      }

      // At a line boundary inside the type, insert a "; " separator (unless the
      // last collected char is an opening brace/angle — no separator needed there).
      if (depth > 0) {
        const t = typeContent.trimEnd();
        if (t && t[t.length - 1] !== "{" && t[t.length - 1] !== "<") {
          typeContent = t + (t.endsWith("=>") ? " " : "; ");
        }
      }
    }

    if (!found) continue;

    // Normalise: "{ x: string; y: number; }" → "{ x: string; y: number }"
    const type = typeContent
      .replace(/;\s*}/g, " }")
      .replace(/^{\s*/, "{ ")
      .trim();

    return {
      propsArg: `${pattern}: ${type}`,
      filteredLines: [...lines.slice(0, i), ...lines.slice(lastLineIdx + 1)],
    };
  }
  return null;
}

/**
 * Split `<script setup>` content into:
 *  - `imports`  — static import statements, hoisted to module level
 *  - `body`     — everything else, placed inside the component function
 *
 * Handles multi-line imports by tracking open `{` depth.
 * Tracks template literal depth so that `import` keywords inside backtick
 * strings (e.g. code-example constants) are not mistaken for module imports.
 */
function splitSetupContent(
  content: string,
  startLine: number,
): { imports: SetupLine[]; body: SetupLine[] } {
  const lines = content.split("\n");
  const imports: SetupLine[] = [];
  const body: SetupLine[] = [];
  let inImport = false;
  // Tracks how many backtick template literals are currently open across lines.
  // Simplified: does not model ${ } expression nesting, which is sufficient for
  // the static import hoisting heuristic used here.
  let templateDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i] ?? "";
    const srcLine = startLine + i;
    const trimmed = text.trimStart();

    // Only classify as an import when we are at the top scope level.
    const atTopLevel = templateDepth === 0;

    if (!inImport && atTopLevel && /^import[\s{*"'`]/.test(trimmed) && !/^import\s*\(/.test(trimmed)) {
      inImport = true;
      imports.push({ text, srcLine });
      // Complete on the same line when it already has  from '...'  or is a bare side-effect import
      if (/from\s+['"`]|^import\s+['"`]/.test(trimmed)) {
        inImport = false;
      }
    } else if (inImport) {
      imports.push({ text, srcLine });
      if (/from\s+['"`]/.test(text)) {
        inImport = false;
      }
    } else {
      body.push({ text, srcLine });
    }

    // Scan the line for unescaped backticks to maintain template literal depth.
    // Single/double quoted strings are skipped so backticks inside them are ignored.
    let inSingle = false;
    let inDouble = false;
    for (let j = 0; j < text.length; j++) {
      const ch = text[j]!;
      if (ch === "\\") { j++; continue; }
      if (inSingle) {
        if (ch === "'") inSingle = false;
      } else if (inDouble) {
        if (ch === '"') inDouble = false;
      } else if (templateDepth > 0) {
        if (ch === "`") templateDepth--;
      } else {
        if (ch === "'") inSingle = true;
        else if (ch === '"') inDouble = true;
        else if (ch === "`") templateDepth++;
      }
    }
  }

  return { imports, body };
}

// ---------------------------------------------------------------------------
// Scope id helpers — <style scoped> support
// ---------------------------------------------------------------------------

/** FNV-1a 32-bit hash → 8-char hex string. Deterministic scope id from filename. */
function fnv1a32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface CssModule {
  styleIndex: number;
  binding: string;
  css: string;
  classMap: Readonly<Record<string, string>>;
  rules: ReadonlyMap<string, string>;
  /** Exact selector/rule offsets in the complete .rsfc source file. */
  locations: ReadonlyMap<string, readonly CssModuleClassLocation[]>;
}

/** Shared runtime/editor view of the names and keys of each CSS Module block. */
export function getCssModules(
  descriptor: Pick<RsfcDescriptor, "filename" | "styles">,
  { includeRules = false }: { includeRules?: boolean } = {},
): CssModule[] {
  const modules: CssModule[] = [];
  descriptor.styles.forEach((style: StyleBlock, styleIndex) => {
    if (!("module" in style.attrs)) return;
    const name = style.attrs.module;
    const ordinal = modules.length;
    const binding = typeof name === "string" && name !== ""
      ? name
      : ordinal === 0 ? "styles" : `styles_${ordinal}`;
    const { css, classMap, rules = new Map<string, string>(), locations: relativeLocations } = transformModuleClasses(
      style.content, fnv1a32(`${descriptor.filename}:${styleIndex}`), style.lang, includeRules,
    );
    const locations = new Map<string, readonly CssModuleClassLocation[]>();
    const offset = style.loc.start.offset;
    for (const [key, entries] of relativeLocations ?? []) {
      locations.set(key, entries.map(entry => ({
        selectorStart: entry.selectorStart + offset,
        selectorEnd: entry.selectorEnd + offset,
        ruleStart: entry.ruleStart + offset,
        ruleEnd: entry.ruleEnd + offset,
      })));
    }

    // Keep authored keys, including dashed ones. Add conventional dot-access
    // aliases only after all exact keys have been registered.
    for (const [key, hash] of Object.entries(classMap)) {
      const alias = key.replace(/-+([a-z0-9])/gi, (_, next: string) => next.toUpperCase());
      if (alias === key || !/^[A-Za-z_$][\w$]*$/.test(alias)
          || Object.prototype.hasOwnProperty.call(classMap, alias)) continue;
      classMap[alias] = hash;
      const rule = rules.get(key);
      if (rule !== undefined) rules.set(alias, rule);
      const definition = locations.get(key);
      if (definition) locations.set(alias, definition);
    }
    modules.push({ styleIndex, binding, css, classMap, rules, locations });
  });
  return modules;
}

/** JS expression for a runtime class map; keep __proto__ as an own key. */
export function cssModuleClassMapExpression(classMap: Readonly<Record<string, string>>): string {
  if (!Object.prototype.hasOwnProperty.call(classMap, "__proto__")) return JSON.stringify(classMap);
  return "{" + Object.entries(classMap).map(([key, value]) =>
    `[${JSON.stringify(key)}]:${JSON.stringify(value)}`).join(",") + "}";
}

export interface GenerateOptions {
  /** Give the synthesized component a name recognized by React Fast Refresh. */
  reactRefresh?: boolean;
}

export function generate(descriptor: RsfcDescriptor, options: GenerateOptions = {}): GeneratedOutput {
  const b = makeBuilder();

  // Detect scoped style blocks and compute a stable scope id from the filename.
  const hasScoped = descriptor.styles.some((s) => "scoped" in s.attrs);
  const scopeId = hasScoped ? `data-v-${fnv1a32(descriptor.filename)}` : null;

  // Whether the component uses <script setup> (affects code layout).
  const hasSetup = descriptor.scriptSetup !== null;

  // -- JSX scope factory (must come before any JSX) -------------------------
  // Pragma comments switch esbuild from the automatic runtime to a custom
  // factory (__h) that stamps every native DOM element with the scope attribute.
  if (scopeId !== null) {
    pushBoilerplate(b, `/** @jsxRuntime classic */`);
    pushBoilerplate(b, `/** @jsx __h */`);
    pushBoilerplate(b, `/** @jsxFrag __f */`);
    pushBoilerplate(b, `import * as __React from "react";`);
    pushBoilerplate(b, `const __h = (t, p, ...c) => __React.createElement(t, typeof t === "string" ? {...(p ?? {}), "${scopeId}": ""} : p, ...c);`);
    pushBoilerplate(b, `const __f = __React.Fragment;`);
  }

  // -- Style blocks — build virtual modules and emit imports ----------------
  // We build the virtualModules array here (alongside the imports) so that
  // CSS module blocks can emit two VMs and two imports atomically.
  const virtualModules: VirtualModule[] = [];

  const cssModules = new Map(getCssModules(descriptor).map((module) => [module.styleIndex, module]));
  for (let i = 0; i < descriptor.styles.length; i++) {
    const style = descriptor.styles[i]!;
    const cssModule = cssModules.get(i);
    // Scoped only applies when module is not set (they are mutually exclusive).
    const isScoped = !cssModule && scopeId !== null && "scoped" in style.attrs;

    let cssContent = style.content;
    if (isScoped) cssContent = scopeCss(cssContent, `[${scopeId}]`, style.lang);

    const styleId = styleVirtualId(descriptor.filename, i, style.lang);

    if (cssModule) {
      const { css: transformedCss, classMap, binding: varName } = cssModule;

      const cssModuleId = `\0rsfc:cssmodule:${descriptor.filename}:${i}`;

      // Style VM: transformed CSS (class names hashed) for injection.
      virtualModules.push({ id: styleId, code: transformedCss });
      // ClassMap VM: JS default export of the classMap for the consumer.
      virtualModules.push({
        id: cssModuleId,
        code: `export default ${cssModuleClassMapExpression(classMap)};`,
        classMap,
        moduleVar: varName,
      });

      pushBoilerplate(b, `import "${styleId}";`);
      pushBoilerplate(b, `import ${varName} from "${cssModuleId}";`);
    } else {
      virtualModules.push({ id: styleId, code: cssContent });
      pushBoilerplate(b, `import "${styleId}";`);
    }
  }

  // -- <script setup>: hoist import statements to module level --------------
  let setupBody: SetupLine[] = [];
  if (descriptor.scriptSetup !== null) {
    const { content, loc } = descriptor.scriptSetup;
    const { imports, body } = splitSetupContent(content, loc.start.line);
    for (const { text, srcLine } of imports) {
      pushMapped(b, text, srcLine, 0);
    }
    setupBody = body;
  }

  // -- <script> block (module level, unchanged) -----------------------------
  if (descriptor.script !== null) {
    const { content, loc } = descriptor.script;
    const contentLines = content.split("\n");
    for (let i = 0; i < contentLines.length; i++) {
      const line = contentLines[i] ?? "";
      pushMapped(b, line, loc.start.line + i, 0);
    }
  }

  // -- clientScript: hoist imports to module level, collect body for later ----
  // Static import declarations cannot appear inside blocks or functions, so we
  // split the block and emit imports here regardless of whether setup is present.
  let clientScriptBody: SetupLine[] = [];
  if (descriptor.clientScript !== null) {
    const { content, loc } = descriptor.clientScript;
    const { imports, body } = splitSetupContent(content, loc.start.line);
    for (const { text, srcLine } of imports) {
      pushMapped(b, text, srcLine, 0);
    }
    clientScriptBody = body;
  }

  // -- When there is no <script setup>, emit clientScript body at module level -
  if (!hasSetup && clientScriptBody.length > 0) {
    pushBoilerplate(b, "if (typeof document !== 'undefined') {");
    for (const { text, srcLine } of clientScriptBody) {
      pushMapped(b, "  " + text, srcLine, 0, 2);
    }
    pushBoilerplate(b, "}");
  }

  // -- Component function ---------------------------------------------------
  // With <script setup>: wrap setup body + clientScript + template together.
  // Without <script setup>: only wrap template (current behaviour).
  if (hasSetup || descriptor.template !== null) {
    // Resolve defineProps<T>() macro so the component function is typed.
    const definePropsResult = hasSetup ? extractDefineProps(setupBody) : null;
    const componentBody = definePropsResult?.filteredLines ?? setupBody;
    const propsArg = definePropsResult?.propsArg ?? "";

    const componentName = options.reactRefresh ? "RSFC__Component" : "__RsfcComponent__";
    pushBoilerplate(b, `export default function ${componentName}(${propsArg}) {`);

    // Setup body (non-import declarations, hooks, etc.)
    for (const { text, srcLine } of componentBody) {
      pushMapped(b, "  " + text, srcLine, 0, 2);
    }

    // clientScript body inside the function when setup is present
    if (hasSetup && clientScriptBody.length > 0) {
      pushBoilerplate(b, "  if (typeof document !== 'undefined') {");
      for (const { text, srcLine } of clientScriptBody) {
        pushMapped(b, "    " + text, srcLine, 0, 4);
      }
      pushBoilerplate(b, "  }");
    }

    if (descriptor.template !== null) {
      const { content, loc } = descriptor.template;
      pushBoilerplate(b, "  return (");
      const templateLines = content.split("\n");
      for (let i = 0; i < templateLines.length; i++) {
        const line = templateLines[i] ?? "";
        pushMapped(b, "    " + line, loc.start.line + i, 0, 4);
      }
      pushBoilerplate(b, "  );");
    }

    pushBoilerplate(b, "}");
  }

  const code = b.lines.join("\n");

  const map: RawSourceMap = {
    version: 3,
    sources: [descriptor.filename],
    sourcesContent: [descriptor.source],
    names: [],
    mappings: b.mappingEntries.join(";"),
  };

  return { code, map, virtualModules };
}

function styleVirtualId(filename: string, index: number, lang?: string): string {
  // Always include a CSS-family extension so Vite's CSS transform pipeline
  // can recognise and process the virtual module by extension.
  const ext = lang && lang !== "css" ? `.${lang}` : ".css";
  return `\0rsfc:style:${filename}:${index}${ext}`;
}
