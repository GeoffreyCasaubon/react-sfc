// Compatibility path for raw Sass, Less and Stylus before their own compiler runs.
/** Append `attr` before any trailing pseudo-elements on a single CSS selector. */
function scopeSelector(sel: string, attr: string): string {
  const trimmed = sel.trim();
  if (!trimmed) return sel;
  const leadWs = /^\s*/.exec(sel)?.[0] ?? "";
  const trailWs = /\s*$/.exec(sel)?.[0] ?? "";
  // Insert attr before trailing double-colon pseudo-elements (::before etc.)
  const pseudoRe = /((?:::[\w-]+(?:\([^)]*\))?)+)$/;
  const m = pseudoRe.exec(trimmed);
  if (m) {
    const base = trimmed.slice(0, trimmed.length - m[0].length);
    return leadWs + base + attr + m[0] + trailWs;
  }
  return leadWs + trimmed + attr + trailWs;
}

function scopeSelectorList(list: string, attr: string): string {
  return list
    .split(",")
    .map((sel) => scopeSelector(sel, attr))
    .join(",");
}

// ---------------------------------------------------------------------------
// CSS Modules helpers
// ---------------------------------------------------------------------------

// Match strings, comments and URL tokens as indivisible units, so a dot in
// quoted attributes, asset paths or comments never becomes a class.
const CSS_LITERAL = String.raw`\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\(\s*(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(?:\\[\s\S]|[^\\)])*)\s*\)`;

export function rewriteLegacyModuleSelector(
  selector: string, blockHash: string, classMap: Record<string, string>,
): string {
  return selector.replace(
    new RegExp(CSS_LITERAL + String.raw`|\.([a-zA-Z_-][a-zA-Z0-9_-]*)`, "gi"),
    (token: string, name: string | undefined) => {
      if (name === undefined) return token;
      return "." + (classMap[name] ??= name + "_" + blockHash);
    },
  );
}

export function transformLegacyModuleClasses(
  css: string, blockHash: string, lang?: string,
): { css: string; classMap: Record<string, string> } {
  const classMap: Record<string, string> = Object.create(null);
  const transformSelector = (selector: string) => rewriteLegacyModuleSelector(selector, blockHash, classMap);

  // Indented preprocessors can omit every brace. Preserve support for those
  // sources while still leaving literals (including URLs) untouched.
  const boundaries = new RegExp(CSS_LITERAL + String.raw`|([{};()[\]])`, "gi");
  let out = "";
  let start = 0;
  let groupDepth = 0;
  let sawBlock = false;
  let match: RegExpExecArray | null;
  while ((match = boundaries.exec(css)) !== null) {
    const token = match[1];
    if (token === "(" || token === "[") groupDepth++;
    else if (token === ")" || token === "]") groupDepth = Math.max(0, groupDepth - 1);
    else if (token && groupDepth === 0) {
      const prelude = css.slice(start, match.index);
      const rule = prelude.replace(/^(?:\s|\/\*[\s\S]*?\*\/)*/, "");
      // Most at-rule parameters are not selectors. Rule bodies, including
      // nested selectors under at-rules, are scanned independently.
      if (token === "{") {
        sawBlock = true;
        const hasSelector = !rule.startsWith("@") || /^@(?:scope|nest|at-root)\b/i.test(rule);
        out += !hasSelector || /^--[\w-]+\s*:/.test(rule)
          ? prelude : transformSelector(prelude);
      } else out += prelude;
      out += token;
      start = boundaries.lastIndex;
    }
  }
  if (!sawBlock && (lang === "sass" || lang === "styl" || lang === "stylus")) {
    return { css: transformSelector(css), classMap };
  }
  return { css: out + css.slice(start), classMap };
}

// @-rules whose entire block must be passed through unchanged (no selector inside).
const SKIP_AT = /^@(?:keyframes|font-face|charset|import|layer|namespace)[\s({]/i;

/**
 * Append `attr` to every CSS selector in `css`.
 * @keyframes / @font-face blocks are left untouched.
 * @media / @supports contents are recursively scoped.
 * Works on both plain CSS and raw SCSS (before compilation).
 */
export function scopeLegacyCss(css: string, attr: string): string {
  let out = "";
  let i = 0;
  let depth = 0;
  let skipAt = -1; // depth at which we entered a skip @-rule block

  while (i < css.length) {
    const open = css.indexOf("{", i);
    const close = css.indexOf("}", i);
    if (open === -1 && close === -1) { out += css.slice(i); break; }

    const isOpen = open !== -1 && (close === -1 || open < close);
    if (isOpen) {
      const token = css.slice(i, open);
      if (skipAt >= 0) {
        out += token + "{";
      } else if (SKIP_AT.test(token.trim())) {
        skipAt = depth;
        out += token + "{";
      } else if (token.trim().startsWith("@")) {
        // @media, @supports, etc. — scope contents, not the @-rule itself
        out += token + "{";
      } else {
        out += scopeSelectorList(token, attr) + "{";
      }
      i = open + 1;
      depth++;
    } else {
      out += css.slice(i, close + 1);
      i = close + 1;
      depth--;
      if (skipAt >= 0 && depth === skipAt) skipAt = -1;
    }
  }
  return out;
}
