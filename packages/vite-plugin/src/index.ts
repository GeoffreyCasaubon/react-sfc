import type { Plugin, TransformResult, ModuleNode } from "vite";
import { transformWithOxc } from "vite";
import { parse, generate } from "@g-casau/rsfc-core";
import type { CustomBlock, GeneratedOutput, VirtualModule } from "@g-casau/rsfc-core";

export interface RsfcPluginOptions {
  /**
   * Enable React Fast Refresh instrumentation for the Vite dev client.
   * Also configure @vitejs/plugin-react to include .rsfc files.
   * @default false
   */
  reactRefresh?: boolean;
  /**
   * Glob patterns to include as RSFC files.
   * @default ["**\/*.rsfc"]
   */
  include?: string[] | undefined;
  /**
   * Glob patterns to exclude.
   * @default ["node_modules/**"]
   */
  exclude?: string[] | undefined;
  /**
   * Map of custom block tag names to transform functions.
   * Each function receives the block and the file id, and should return
   * a JavaScript string to append to the module output (or null to ignore).
   *
   * @example
   * ```ts
   * rsfc({
   *   customBlockTransforms: {
   *     graphql: (block) => `export const QUERY = \`${block.content}\`;`,
   *     i18n: (block, id) => `export const messages = ${block.content};`,
   *   },
   * })
   * ```
   */
  customBlockTransforms?: {
    [tag: string]: (block: CustomBlock, id: string) => string | null | undefined;
  } | undefined;
}

// Converts a simple glob pattern (*, **, ?) to a RegExp.
// Handles the common Vite plugin include/exclude cases without extra deps.
function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\x00")
    .replace(/\*/g, "[^/]*")
    .replace(/\x00/g, ".*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`(?:^|/)${escaped}(?:$|[?#])`);
}

function makeFilter(
  include: string[] | undefined,
  exclude: string[] | undefined,
): (id: string) => boolean {
  const includeRe = include?.map(globToRegex);
  const excludeRe = exclude?.map(globToRegex);

  return (id: string) => {
    const clean = id.split("?")[0]!;

    if (excludeRe?.some((re) => re.test(clean))) return false;
    if (includeRe) return includeRe.some((re) => re.test(clean));
    return clean.endsWith(".rsfc");
  };
}

/**
 * Vite plugin for React Single File Components.
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import rsfc from "@g-casau/rsfc-vite-plugin";
 * export default defineConfig({ plugins: [rsfc()] });
 * ```
 */
export default function rsfc(options: RsfcPluginOptions = {}): Plugin {
  const virtualModuleCache = new Map<string, string>();
  // HMR compares generated output, not just raw script/template blocks.
  const compilations = new Map<string, Compilation>();
  let refreshDevClient = false;

  function compile(source: string, id: string, warn: (message: string) => void): Compilation {
    const descriptor = parse(source, { filename: id });
    for (const err of descriptor.errors) {
      warn(`[rsfc] ${err.message} (${id}:${err.loc.start.line + 1})`);
    }

    // Keep the generated name consistent across environments sharing the HMR
    // cache; refresh instrumentation itself is restricted to the dev client.
    const output = generate(descriptor, { reactRefresh: options.reactRefresh === true });
    const customBlocks = descriptor.customBlocks.filter((block) => options.customBlockTransforms?.[block.tag]);
    return { output, customBlocks, scoped: descriptor.styles.some((style) => "scoped" in style.attrs) };
  }

  function updateCache(id: string, current: Compilation): void {
    const previous = compilations.get(id);
    const currentIds = new Set(current.output.virtualModules.map((vm) => vm.id));
    for (const vm of previous?.output.virtualModules ?? []) {
      if (!currentIds.has(vm.id)) virtualModuleCache.delete(vm.id);
    }
    for (const vm of current.output.virtualModules) {
      virtualModuleCache.set(vm.id, vm.code);
    }
    compilations.set(id, current);
  }

  const filter = makeFilter(
    options.include ?? ["**/*.rsfc"],
    options.exclude ?? ["node_modules/**"],
  );

  return {
    name: "vite-plugin-rsfc",
    enforce: "pre",

    configResolved(config) {
      refreshDevClient = options.reactRefresh === true
        && config.command === "serve"
        && !config.isProduction
        && config.server.hmr !== false;
    },

    resolveId(id) {
      // Only claim ids that we registered during a previous transform call.
      return virtualModuleCache.has(id) ? id : null;
    },

    load(id) {
      const code = virtualModuleCache.get(id);
      return code !== undefined ? { code } : null;
    },

    async transform(code, id): Promise<TransformResult | null> {
      if (!filter(id)) return null;

      const current = compile(code, id, (message) => this.warn(message));
      updateCache(id, current);

      // Append custom block output before OXC so TypeScript is stripped there too.
      let extraCode = "";
      for (const block of current.customBlocks) {
        const result = options.customBlockTransforms?.[block.tag]?.(block, id);
        if (result != null) extraCode += "\n" + result;
      }

      // Strip TypeScript and transform JSX via OXC. Using a synthetic .tsx
      // filename so OXC applies both TS stripping and JSX transformation,
      // which it would skip for the raw .rsfc id.
      const refresh = refreshDevClient && this.environment?.config.consumer === "client";
      const stripped = await transformWithOxc(current.output.code + extraCode, id + ".tsx", {
        lang: "tsx",
        target: "esnext",
        // Core supplies @jsx/@jsxFrag for scoped markup; OXC ignores them in automatic mode.
        jsx: { runtime: current.scoped ? "classic" : "automatic", refresh },
      });

      return { code: stripped.code, map: stripped.map } as unknown as TransformResult;
    },

    async handleHotUpdate({ file, read, modules, server, timestamp }) {
      if (!filter(file)) return;

      const previous = compilations.get(file);
      const current = compile(await read(), file, (message) => server.config.logger.warn(message));
      updateCache(file, current);

      const virtualNodes = current.output.virtualModules
        .map((vm) => server.moduleGraph.getModuleById(vm.id))
        .filter((m): m is ModuleNode => m !== null && m !== undefined);

      const affected = [...new Set([...modules, ...virtualNodes])];
      const stableStyles = previous && hasStableStyleBindings(previous, current);
      if (refreshDevClient && previous && !stableStyles && affected.length > 0) {
        // Refresh can accept the component before its new style graph is live.
        // Reload these uncommon edits so markup, stylesheet imports, and
        // generated class maps are evaluated together.
        const invalidated = new Set<ModuleNode>();
        for (const mod of affected) {
          server.moduleGraph.invalidateModule(mod, invalidated, timestamp, true);
        }
        server.ws.send({ type: "full-reload" });
        return [];
      }

      if (previous && stableStyles && canUpdateCssOnly(previous, current)) {
        const changedCss = current.output.virtualModules.filter(
          (vm, i) => vm.code !== previous.output.virtualModules[i]?.code,
        );
        const changedNodes = changedCss
          .map((vm) => server.moduleGraph.getModuleById(vm.id))
          .filter((m): m is ModuleNode => m !== null && m !== undefined);
        if (changedNodes.length > 0 && changedNodes.length === changedCss.length) {
          return changedNodes;
        }
      }

      // New/removed imports, scoped markup, and CSS Module class maps need
      // to invalidate the source module as well as any existing virtual modules.
      return affected;
    },
  };
}

interface Compilation {
  output: GeneratedOutput;
  customBlocks: CustomBlock[];
  scoped: boolean;
}

function sameTopology(previous: readonly VirtualModule[], next: readonly VirtualModule[]): boolean {
  return previous.length === next.length && previous.every(
    (vm, i) => vm.id === next[i]?.id && vm.moduleVar === next[i]?.moduleVar,
  );
}

function canUpdateCssOnly(previous: Compilation, next: Compilation): boolean {
  return previous.output.code === next.output.code
    && JSON.stringify(previous.customBlocks) === JSON.stringify(next.customBlocks);
}

function hasStableStyleBindings(previous: Compilation, next: Compilation): boolean {
  return previous.scoped === next.scoped
    && sameTopology(previous.output.virtualModules, next.output.virtualModules)
    && previous.output.virtualModules.every(
      // Class maps are virtual JavaScript; CSS-only invalidation would keep
      // the component's old bindings when classes are added or removed.
      (vm, i) => vm.moduleVar === undefined || vm.code === next.output.virtualModules[i]?.code,
    );
}
