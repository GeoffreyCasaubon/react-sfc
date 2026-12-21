import postcss, { type AtRule, type Root, type Rule } from "postcss";
import selectorParser from "postcss-selector-parser";
import {
  rewriteLegacyModuleSelector,
  scopeLegacyCss,
  transformLegacyModuleClasses,
} from "./legacy-styles.js";

const RAW_PREPROCESSORS = new Set(["scss", "sass", "less", "styl", "stylus"]);
const SELECTOR_AT_RULES = new Set(["scope", "nest", "at-root"]);
const KEYFRAMES = /^(?:-\w+-)?keyframes$/i;

function parseStylesheet(css: string): Root | null {
  try {
    return postcss.parse(css);
  } catch (error) {
    if (error instanceof Error && error.name === "CssSyntaxError") return null;
    throw error;
  }
}

function parseSelector(selector: string): ReturnType<ReturnType<typeof selectorParser>["astSync"]> | null {
  try {
    return selectorParser().astSync(selector);
  } catch {
    // A draft or unsupported selector can reach the generator during editing.
    // Leave diagnostics to the downstream CSS tool instead of mangling it.
    return null;
  }
}

function insideKeyframes(rule: Rule): boolean {
  for (let parent: Rule["parent"] | Root["parent"] = rule.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && KEYFRAMES.test((parent as AtRule).name)) return true;
  }
  return false;
}

export function scopeCss(css: string, attr: string, lang?: string): string {
  if (lang && RAW_PREPROCESSORS.has(lang)) return scopeLegacyCss(css, attr);
  const root = parseStylesheet(css);
  const scope = parseSelector(attr)?.first;
  if (!root || !scope) return css;

  root.walkRules((rule) => {
    if (insideKeyframes(rule)) return;
    const ast = parseSelector(rule.selector);
    if (!ast) return;
    for (const selector of ast.nodes) {
      // Add the scope to the subject, outside any functional pseudo-class.
      // A pseudo-element must stay after the new attribute.
      const lastCombinator = selector.nodes.reduce((last, node, index) =>
        node.type === "combinator" ? index : last, -1);
      const pseudoElement = selector.nodes.slice(lastCombinator + 1).find(
        (node) => node.type === "pseudo" && /^(?:::|:(?:before|after|first-line|first-letter)$)/i.test(node.value),
      );
      const scopeNodes = scope.nodes.map((node) => node.clone());
      if (pseudoElement) {
        for (const node of scopeNodes) selector.insertBefore(pseudoElement, node);
        continue;
      }
      const tail = selector.last;
      const scopeTail = scopeNodes[scopeNodes.length - 1];
      if (tail && scopeTail) {
        scopeTail.spaces.after = tail.spaces.after;
        tail.spaces.after = "";
      }
      for (const node of scopeNodes) selector.append(node);
    }
    rule.selector = ast.toString();
  });
  return root.toString();
}

interface ModuleClassTransform {
  css: string;
  classMap: Record<string, string>;
  /** Original rule text keyed by authored selector, not by its hashed name. */
  rules?: Map<string, string>;
}

export function transformModuleClasses(
  css: string, blockHash: string, lang?: string, includeRules = false,
): ModuleClassTransform {
  if (lang && RAW_PREPROCESSORS.has(lang)) return transformLegacyModuleClasses(css, blockHash, lang);
  const root = parseStylesheet(css);
  const classMap: Record<string, string> = Object.create(null);
  if (!root) return { css, classMap };
  const rules = includeRules ? new Map<string, string>() : undefined;

  root.walk((node) => {
    if (node.type === "atrule" && SELECTOR_AT_RULES.has(node.name.toLowerCase())) {
      // These preludes can mix selector groups and at-rule syntax.
      node.params = rewriteLegacyModuleSelector(node.params, blockHash, classMap);
      return;
    }
    if (node.type !== "rule" || insideKeyframes(node)) return;
    const ast = parseSelector(node.selector);
    if (!ast) return;
    let originalRule: string | undefined;
    ast.walkClasses((className) => {
      const name = className.value;
      if (rules && !rules.has(name)) {
        // PostCSS offsets point into the original block even after earlier
        // (possibly nested) selectors have been rewritten.
        const start = node.source?.start?.offset;
        const end = node.source?.end?.offset;
        if (start !== undefined && end !== undefined) {
          originalRule ??= css.slice(start, end);
          rules.set(name, originalRule);
        }
      }
      className.value = classMap[name] ??= name + "_" + blockHash;
    });
    node.selector = ast.toString();
  });
  return { css: root.toString(), classMap, ...(rules && { rules }) };
}
