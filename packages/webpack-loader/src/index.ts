import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { LoaderContext } from "webpack";
import { parse, generate, compileCss, buildStyleIIFE, cssModuleClassMapExpression } from "@g-casau/rsfc-core";
import type { VirtualModule } from "@g-casau/rsfc-core";
import { parseWebpackStylePath, webpackStylePath } from "./style-request.js";

export interface RsfcLoaderOptions {
  /** Prepare output for the bundler’s native React Fast Refresh transform. */
  reactRefresh?: boolean;
  /** Use a bundler’s native CSS pipeline instead of browser-side injection. */
  styles?: "inline" | "webpack" | "turbopack";
}

/**
 * Webpack loader for React Single File Components.
 *
 * @example
 * ```js
 * // webpack.config.js / next.config.ts
 * config.module.rules.push({
 *   test: /\.rsfc$/,
 *   use: [{ loader: "@g-casau/rsfc-webpack-loader" }],
 * });
 * ```
 */
export default function rsfcLoader(
  this: LoaderContext<RsfcLoaderOptions>,
  source: string
): void {
  const callback = this.async();
  const { resourcePath } = this;

  // Must be called synchronously before any async work.
  this.cacheable(true);
  this.addDependency(resourcePath);

  void (async (): Promise<void> => {
    try {
      const { reactRefresh = false, styles = "inline" } = this.getOptions();
      const virtualCss = styles === "webpack" ? parseWebpackStylePath(resourcePath) : undefined;
      const styleIndex = virtualCss?.index ?? (styles === "turbopack"
        ? new URLSearchParams(this.resourceQuery).get("rsfc-style")
        : null);
      const filename = virtualCss?.filename ?? resourcePath;
      if (virtualCss) this.addDependency(filename);
      const descriptor = parse(virtualCss ? await readFile(filename, "utf8") : source, { filename });

      // Report diagnostics once, on the component module.
      for (const err of styleIndex === null ? descriptor.errors : []) {
        this.emitWarning(
          new Error(
            `[rsfc] ${err.message} (${filename}:${err.loc.start.line + 1})`
          )
        );
      }

      const output = generate(descriptor, { reactRefresh });
      if (styles !== "inline" && styleIndex !== null) {
        const style = output.virtualModules.filter(vm => vm.moduleVar === undefined)[Number(styleIndex)];
        if (!/^(0|[1-9]\d*)$/.test(styleIndex) || !style) {
          throw new Error(`[rsfc] Unknown style block ${styleIndex} in ${resourcePath}`);
        }
        callback(null, await compileCss(style));
        return;
      }

      const code = styles === "inline"
        ? await injectStyles(output.code, output.virtualModules, reactRefresh ? resourcePath : undefined)
        : importStyles(output.code, output.virtualModules, resourcePath, styles);

      // Pass the V3 source map as the third callback argument.
      // Webpack accepts plain V3 objects here (the class-based type is a Rollup
      // artefact — at runtime webpack reads properties directly).
      callback(
        null,
        code,
        output.map as unknown as Parameters<typeof callback>[2]
      );
    } catch (err) {
      callback(err instanceof Error ? err : new Error(String(err)));
    }
  })();
}

/**
 * Import each style as a separate CSS dependency next to its component.
 * Webpack uses a virtual .css file; Turbopack uses a split resource query.
 */
function importStyles(
  code: string,
  virtualModules: VirtualModule[],
  resourcePath: string,
  bundler: "webpack" | "turbopack",
): string {
  const relative = `./${basename(resourcePath)}`;
  let index = 0;
  for (const vm of virtualModules) {
    if (vm.moduleVar !== undefined) {
      code = inlineClassMap(code, vm);
      continue;
    }
    const cssImport = bundler === "webpack"
      ? webpackStylePath(relative, index)
      : `${relative}?rsfc-style=${index}`;
    index++;
    code = code.replace(`import "${vm.id}";`, () => `import ${JSON.stringify(cssImport)};`);
  }
  return code;
}

function inlineClassMap(code: string, vm: VirtualModule): string {
  return code.replace(
    `import ${vm.moduleVar} from "${vm.id}";`,
    () => `const ${vm.moduleVar} = ${cssModuleClassMapExpression(vm.classMap ?? {})};`,
  );
}

/**
 * Replace each `import "\0rsfc:style:…";` emitted by the generator with an
 * inline IIFE that appends a `<style>` element to the document.
 *
 * For `.scss`/`.sass` virtual modules the raw source is compiled with Dart Sass
 * before injection. `sass` must be installed by the consumer.
 *
 * The `typeof document !== 'undefined'` guard makes this SSR-safe: on the
 * server the injection is skipped without throwing.
 */
async function injectStyles(
  code: string,
  virtualModules: VirtualModule[],
  refreshPath?: string,
): Promise<string> {
  let result = code;
  let styleIdx = 0;
  const styles: { importStatement: string; css: string }[] = [];
  for (const vm of virtualModules) {
    if (vm.moduleVar !== undefined) {
      result = inlineClassMap(result, vm);
    } else {
      // Regular style VM: compile (if needed) and inject via IIFE.
      const importStatement = `import "${vm.id}";`;
      const css = await compileCss(vm);
      if (refreshPath !== undefined) {
        styles.push({ importStatement, css });
      } else {
        result = result.replace(importStatement, () => buildStyleIIFE(css, styleIdx++));
      }
    }
  }
  if (refreshPath === undefined) return result;

  // One key per component file with separate tags for each block, so a refresh
  // updates CSS in place and removes deleted blocks without disturbing cascade order.
  const key = createHash("sha256").update(refreshPath).digest("hex");
  const update = buildRefreshStyles(key, styles.map(({ css }) => css));
  if (styles.length === 0) return result + "\n" + update;
  for (const [index, { importStatement }] of styles.entries()) {
    result = result.replace(importStatement, () => index === 0 ? update : "");
  }
  return result;
}

function buildRefreshStyles(key: string, css: string[]): string {
  return [
    `if (typeof document !== 'undefined') {`,
    `const previous = document.querySelectorAll('style[data-rsfc-refresh="${key}"]');`,
    `let prior;`,
    `${JSON.stringify(css)}.forEach((text, index) => {`,
    `const style = previous[index] ?? document.createElement('style');`,
    `if (!previous[index]) {`,
    `style.setAttribute('data-rsfc-refresh', '${key}');`,
    `if (prior) prior.after(style); else (document.head ?? document.documentElement).appendChild(style);`,
    `}`,
    `if (style.textContent !== text) style.textContent = text;`,
    `prior = style;`,
    `});`,
    `for (let i = ${css.length}; i < previous.length; i++) previous[i].remove();`,
    `}`,
  ].join(" ");
}
