import { dirname, resolve } from "node:path";
import type tsServer from "typescript/lib/tsserverlibrary";

export const VIRTUAL_EXT = ".__rsfc__.tsx";
export type ResolutionHost = Pick<
  tsServer.LanguageServiceHost,
  "resolveModuleNameLiterals" | "resolveModuleNames"
>;

export function installRsfcModuleResolution(
  host: ResolutionHost,
  ts: typeof tsServer,
  fileExists: (file: string) => boolean,
): void {
  function redirect(
    name: string,
    containingFile: string,
    original: tsServer.ResolvedModule | undefined,
  ): tsServer.ResolvedModuleFull | undefined {
    let rsfcPath: string;
    if (original) {
      // Preserve prior redirects for hosts resolving RSFC themselves. An
      // ordinary TS result or declaration shim remains authoritative.
      if (!original.resolvedFileName.endsWith(".rsfc")) return;
      rsfcPath = original.resolvedFileName;
    } else {
      // TypeScript does not normally resolve unknown extensions. Only
      // synthesize a result for an existing, explicitly relative RSFC file.
      if (!name.endsWith(".rsfc") || !/^\.\.?\//.test(name)) return;
      rsfcPath = resolve(dirname(containingFile), name).replace(/\\/g, "/");
      if (!fileExists(rsfcPath)) return;
    }

    return {
      ...original,
      resolvedFileName: rsfcPath + VIRTUAL_EXT,
      extension: ts.Extension.Tsx,
      isExternalLibraryImport: original?.isExternalLibraryImport ?? false,
    };
  }

  if (host.resolveModuleNameLiterals) {
    // Current tsserver uses this API: preserve normal results and the
    // resolver's associated lookup metadata for caching and invalidation.
    const originalResolve = host.resolveModuleNameLiterals.bind(host);
    host.resolveModuleNameLiterals = (...args) =>
      originalResolve(...args).map((result, i) => {
        const name = args[0][i]?.text;
        if (name === undefined) return result;
        const resolved = redirect(name, args[1], result.resolvedModule);
        return resolved ? { ...result, resolvedModule: resolved } : result;
      });
  } else if (host.resolveModuleNames) {
    const originalResolve = host.resolveModuleNames.bind(host);
    host.resolveModuleNames = (...args) =>
      originalResolve(...args).map((result, i) => {
        const name = args[0][i];
        return name === undefined ? result : redirect(name, args[1], result) ?? result;
      });
  }
}
