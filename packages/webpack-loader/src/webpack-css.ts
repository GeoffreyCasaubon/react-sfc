import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Compiler } from "webpack";
import VirtualModulesPlugin from "webpack-virtual-modules";
import { parseWebpackStylePath } from "./style-request.js";

/**
 * Make extracted styles real CSS resources in Webpack's virtual filesystem.
 * Next.js collects Server Component styles by resolved filename. A Webpack
 * match-resource alias alone is not sufficient for that step.
 */
export class RsfcWebpackCssPlugin {
  apply(compiler: Compiler): void {
    const plugin = "RsfcWebpackCssPlugin";
    const virtual = new VirtualModulesPlugin();
    const watched = new Set<string>();
    virtual.apply(compiler);

    compiler.hooks.normalModuleFactory.tap(plugin, factory => {
      factory.hooks.beforeResolve.tap(plugin, data => {
        const resource = resolve(data.context, data.request);
        const style = parseWebpackStylePath(resource);
        if (!style || watched.has(resource) || !existsSync(style.filename)) return;
        if (existsSync(resource)) {
          throw new Error(`[rsfc] ${resource} is reserved for generated component styles.`);
        }
        virtual.writeModule(resource, "");
        watched.add(resource);
      });
    });
  }
}
