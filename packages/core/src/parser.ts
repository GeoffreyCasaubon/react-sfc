import type {
  CustomBlock,
  RsfcBlock,
  RsfcBlockKind,
  RsfcDescriptor,
  RsfcParseError,
  SourceLocation,
  SourcePosition,
  StyleBlock,
} from "./types.js";

// Match any tag that looks like a component-style block: starts with a letter,
// followed by alphanumeric characters. This captures known kinds, <docs>, and
// arbitrary custom blocks (<graphql>, <i18n>, etc.).
const OPEN_TAG_SRC = `<([a-zA-Z][a-zA-Z0-9]*)((?:\\s[^>]*)?)>`;
const ATTR_RE = /(\w[\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/g;

/** Compute line, column, and offset for an index within `source`. */
function positionAt(source: string, offset: number): SourcePosition {
  let line = 0;
  let lineStart = 0;
  for (let i = 0; i < offset; i++) {
    if (source[i] === "\n") {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart, offset };
}

function locAt(source: string, start: number, end: number): SourceLocation {
  return {
    start: positionAt(source, start),
    end: positionAt(source, end),
  };
}

function parseAttrs(
  attrsStr: string
): { lang: string | undefined; attrs: Record<string, string | true> } {
  const attrs: Record<string, string | true> = {};
  let lang: string | undefined;

  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(attrsStr)) !== null) {
    if (m[0].length === 0) {
      ATTR_RE.lastIndex++;
      continue;
    }
    const key = m[1];
    if (key === undefined || key === "") continue;
    const value = m[2] ?? m[3] ?? m[4];

    if (key === "lang") {
      lang = value;
    } else {
      attrs[key] = value !== undefined ? value : true;
    }
  }

  return { lang, attrs };
}

function skipQuoted(source: string, start: number): number {
  const quote = source[start]!;
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i++]!;
    if (ch === "\\") i++;
    else if (ch === quote) break;
  }
  return i;
}

function skipJsComment(source: string, start: number): number {
  if (source.startsWith("//", start)) {
    let i = start + 2;
    while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i++;
    return i;
  }
  if (source.startsWith("/*", start)) {
    const end = source.indexOf("*/", start + 2);
    return end === -1 ? source.length : end + 2;
  }
  return start;
}

function skipJsRegex(source: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === "\n" || ch === "\r") return start;
    if (ch === "\\") i++;
    else if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      i++;
      while (i < source.length && /[a-z]/i.test(source[i]!)) i++;
      return i;
    }
  }
  return start;
}

function canStartExpression(source: string, from: number, start: number): boolean {
  let prev = start - 1;
  while (prev >= from && /\s/.test(source[prev]!)) prev--;
  if (prev < from || /[=(,:!?&|>{;\[]/.test(source[prev]!)) return true;
  const word = source.slice(Math.max(from, prev - 5), prev + 1);
  return word === "return" && (prev - 6 < from || !/[\w$]/.test(source[prev - 6]!));
}

// JSX text is not JavaScript: quotes are ordinary characters except inside a
// tag attribute or a brace expression. Skip a complete element as one token.
function skipJsxElement(source: string, start: number): number {
  const opening = /^<([A-Za-z_$][\w$.:-]*)?(?=[\s/>])/.exec(source.slice(start));
  if (!opening) return start;
  const name = opening[1] ?? "";
  let i = start + opening[0].length;
  while (i < source.length && source[i] !== ">") {
    const ch = source[i]!;
    if (ch === "<") return start;
    if (ch === '"' || ch === "'") i = skipQuoted(source, i);
    else if (ch === "{") {
      const end = skipJsExpression(source, i);
      if (end === i) return start;
      i = end;
    } else i++;
  }
  if (i >= source.length) return start;
  if (source[i - 1] === "/") return i + 1;
  i++;
  while (i < source.length) {
    if (source.startsWith("</", i)) {
      const close = /^<\/([A-Za-z_$][\w$.:-]*)?\s*>/.exec(source.slice(i));
      return close && (close[1] ?? "") === name ? i + close[0].length : start;
    }
    if (source[i] === "<" || source[i] === "{") {
      const end = source[i] === "<" ? skipJsxElement(source, i) : skipJsExpression(source, i);
      if (end === i) return start;
      i = end;
    } else i++;
  }
  return start;
}

function skipJsExpression(source: string, start: number): number {
  let depth = 1;
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "{") depth++;
    if (ch === "}" && --depth === 0) return i + 1;
    const end = skipContentToken(source, start + 1, i, true, false);
    i = end > i ? end : i + 1;
  }
  return start;
}

function skipContentToken(
  source: string, from: number, i: number, javascript: boolean, template: boolean,
): number {
  const ch = source[i]!;
  if (ch === '"' || ch === "'" || ch === "\u0060") return skipQuoted(source, i);
  if (ch === "/" && (javascript || template)) {
    const end = skipJsComment(source, i);
    if (end !== i) return end;
    if (canStartExpression(source, from, i)) return skipJsRegex(source, i);
  }
  if (ch === "<" && (template || (javascript && canStartExpression(source, from, i)))) {
    return skipJsxElement(source, i);
  }
  return i;
}

/** Return the closing tag offset, ignoring quoted strings, JS comments and JSX. */
function findClosingTag(source: string, tagName: string, from: number): number {
  const closing = "</" + tagName + ">";
  const javascript = tagName === "script" || tagName === "clientScript";
  const template = tagName === "template";
  let i = from;
  let lineCommentClose = -1;
  while (i < source.length) {
    if (source.startsWith(closing, i)) return i;
    const end = skipContentToken(source, from, i, javascript, template);
    if (javascript && source.startsWith("//", i)) {
      const candidate = source.lastIndexOf(closing, end - closing.length);
      if (candidate >= i) lineCommentClose = candidate;
    }
    i = end > i ? end : i + 1;
  }
  // A trailing line comment can share its line with the actual closing tag.
  // Prefer a non-comment closing tag when one exists, but don't drop the block
  // if the only viable boundary ends the last comment.
  return lineCommentClose;
}

export function parse(
  source: string,
  options: { filename: string }
): RsfcDescriptor {
  const descriptor: RsfcDescriptor = {
    filename: options.filename,
    source,
    script: null,
    scriptSetup: null,
    clientScript: null,
    template: null,
    styles: [],
    docs: null,
    customBlocks: [],
    errors: [],
  };

  const errors: RsfcParseError[] = [];
  const openTagRe = new RegExp(OPEN_TAG_SRC, "g");

  let match: RegExpExecArray | null;
  while ((match = openTagRe.exec(source)) !== null) {
    // Recovery from an unclosed block can see nested self-closing JSX. It
    // does not have (or need) a corresponding closing tag.
    if (match[0].endsWith("/>")) continue;
    const tagName = match[1]!;
    const attrsStr = match[2] as string;
    const openTagEnd = match.index + match[0].length;

    const closingTag = `</${tagName}>`;
    const closeIdx = findClosingTag(source, tagName, openTagEnd);

    if (closeIdx === -1) {
      errors.push({
        message: `Missing closing tag </${tagName}>`,
        loc: locAt(source, match.index, openTagEnd),
      });
      continue;
    }

    const content = source.slice(openTagEnd, closeIdx);
    const loc = locAt(source, openTagEnd, closeIdx);
    const { lang, attrs } = parseAttrs(attrsStr);

    switch (tagName) {
      case "script": {
        const block: RsfcBlock = { kind: "script", content, loc, attrs, ...(lang !== undefined ? { lang } : {}) };
        if ("setup" in attrs) {
          if (descriptor.scriptSetup !== null) {
            errors.push({ message: "Duplicate <script setup> block", loc });
          } else {
            descriptor.scriptSetup = block;
          }
        } else {
          if (descriptor.script !== null) {
            errors.push({ message: "Duplicate <script> block", loc });
          } else {
            descriptor.script = block;
          }
        }
        break;
      }
      case "clientScript": {
        const block: RsfcBlock = { kind: "clientScript", content, loc, attrs, ...(lang !== undefined ? { lang } : {}) };
        if (descriptor.clientScript !== null) {
          errors.push({ message: "Duplicate <clientScript> block", loc });
        } else {
          descriptor.clientScript = block;
        }
        break;
      }
      case "template": {
        const block: RsfcBlock = { kind: "template", content, loc, attrs, ...(lang !== undefined ? { lang } : {}) };
        if (descriptor.template !== null) {
          errors.push({ message: "Duplicate <template> block", loc });
        } else {
          descriptor.template = block;
        }
        break;
      }
      case "style": {
        const block: RsfcBlock = { kind: "style", content, loc, attrs, ...(lang !== undefined ? { lang } : {}) };
        descriptor.styles.push(block as StyleBlock);
        break;
      }
      case "docs": {
        const block: RsfcBlock = { kind: "docs", content, loc, attrs, ...(lang !== undefined ? { lang } : {}) };
        if (descriptor.docs !== null) {
          errors.push({ message: "Duplicate <docs> block", loc });
        } else {
          descriptor.docs = block;
        }
        break;
      }
      default: {
        const customBlock: CustomBlock = {
          kind: "custom",
          tag: tagName,
          content,
          loc,
          attrs,
          ...(lang !== undefined ? { lang } : {}),
        };
        descriptor.customBlocks.push(customBlock);
        break;
      }
    }

    // Skip past the closing tag so nested tags inside block content
    // are not mistakenly picked up as top-level blocks.
    openTagRe.lastIndex = closeIdx + closingTag.length;
  }

  descriptor.errors = errors;
  return descriptor;
}
