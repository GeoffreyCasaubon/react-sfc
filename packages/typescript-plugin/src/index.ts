import type tsServer from "typescript/lib/tsserverlibrary";
import { makeVirtualContent } from "./virtual.js";
import { mapRsfcDefinitions } from "./definitions.js";
import { installRsfcModuleResolution, VIRTUAL_EXT } from "./resolution.js";

// ---------------------------------------------------------------------------
// @g-casau/rsfc-typescript-plugin
//
// A TypeScript Language Service Plugin that gives IDEs accurate prop types
// when importing `.rsfc` components.
//
// How it works:
//   import Counter from "./Counter.rsfc"
//   → TypeScript resolves the .rsfc file
//   → plugin redirects it to a virtual .rsfc.__rsfc__.tsx file
//   → the virtual file is generated from the <script> / <script setup> block
//   → TypeScript type-checks against the virtual file's exports
//
// Usage (tsconfig.json):
//   "compilerOptions": {
//     "plugins": [{ "name": "@g-casau/rsfc-typescript-plugin" }]
//   }
// ---------------------------------------------------------------------------

function init(modules: { typescript: typeof tsServer }) {
  const ts = modules.typescript;

  function create(info: tsServer.server.PluginCreateInfo): tsServer.LanguageService {
    const logger = info.project.projectService.logger;
    const log = (msg: string) => logger.info(`[rsfc] ${msg}`);

    log("plugin loaded");

    const host = info.languageServiceHost;

    // --- readFile helper that delegates to the host or ts.sys ----------------
    function readFile(fileName: string): string | undefined {
      if (host.readFile) return host.readFile(fileName, "utf-8");
      return ts.sys.readFile(fileName, "utf-8");
    }

    function fileExists(fileName: string): boolean {
      if (host.fileExists) return host.fileExists(fileName);
      return ts.sys.fileExists(fileName);
    }

    // --- Virtual file content ------------------------------------------------
    function getVirtualContent(virtualPath: string): string | undefined {
      const rsfcPath = virtualPath.slice(0, -VIRTUAL_EXT.length);
      return makeVirtualContent(rsfcPath, (p) => {
        if (!fileExists(p)) return undefined;
        return readFile(p);
      });
    }

    // --- Override language service host methods -------------------------------

    // Serve virtual file snapshots
    const origGetScriptSnapshot = host.getScriptSnapshot.bind(host);
    host.getScriptSnapshot = (fileName) => {
      if (fileName.endsWith(VIRTUAL_EXT)) {
        const content = getVirtualContent(fileName);
        if (content === undefined) return undefined;
        // tsserver's document registry expects a ScriptInfo for each snapshot,
        // even when the language service supplies the contents virtually.
        const virtualPath = ts.server.toNormalizedPath(fileName);
        const virtualInfo = info.project.projectService.getOrCreateScriptInfoForNormalizedPath(
          virtualPath, false, undefined, ts.ScriptKind.TSX, false,
          { fileExists: (candidate) => candidate === virtualPath },
        );
        virtualInfo?.attachToProject(info.project);
        return ts.ScriptSnapshot.fromString(content);
      }
      return origGetScriptSnapshot(fileName);
    };

    // Make virtual files exist and be readable
    if (host.fileExists) {
      const origFileExists = host.fileExists.bind(host);
      host.fileExists = (fileName) => {
        if (fileName.endsWith(VIRTUAL_EXT)) {
          return origFileExists(fileName.slice(0, -VIRTUAL_EXT.length));
        }
        return origFileExists(fileName);
      };
    }

    if (host.readFile) {
      const origReadFile = host.readFile.bind(host);
      host.readFile = (fileName, encoding) => {
        if (fileName.endsWith(VIRTUAL_EXT)) {
          return getVirtualContent(fileName);
        }
        return origReadFile(fileName, encoding);
      };
    }

    // Include virtual .tsx files in the project
    const origGetScriptFileNames = host.getScriptFileNames.bind(host);
    host.getScriptFileNames = () => {
      const names = origGetScriptFileNames();
      const virtual = names
        .filter((n) => n.endsWith(".rsfc"))
        .map((n) => n + VIRTUAL_EXT);
      return [...names, ...virtual];
    };

    // Version tracks .rsfc source (virtual file is always in sync)
    const origGetScriptVersion = host.getScriptVersion.bind(host);
    host.getScriptVersion = (fileName) => {
      if (fileName.endsWith(VIRTUAL_EXT)) {
        return origGetScriptVersion(fileName.slice(0, -VIRTUAL_EXT.length)) + "-virtual";
      }
      return origGetScriptVersion(fileName);
    };

    installRsfcModuleResolution(host, ts, fileExists);

    log("host patched");

    const service = info.languageService;
    function readDefinitionSource(fileName: string): string | undefined {
      const source = readFile(fileName);
      if (source === undefined) return undefined;

      // tsserver converts definition spans to line/column through ScriptInfo.
      // Register the original file for navigation, but do not attach it to the
      // TypeScript project (the synthetic TSX file is the compilation input).
      info.project.projectService.getOrCreateScriptInfoForNormalizedPath(
        ts.server.toNormalizedPath(fileName), false, undefined,
        ts.ScriptKind.Deferred, false,
      );
      return source;
    }

    return {
      ...service,
      getDefinitionAtPosition(...args) {
        return mapRsfcDefinitions(service.getDefinitionAtPosition(...args), readDefinitionSource);
      },
      getDefinitionAndBoundSpan(...args) {
        const result = service.getDefinitionAndBoundSpan(...args);
        const definitions = mapRsfcDefinitions(result?.definitions, readDefinitionSource);
        return result && definitions ? { ...result, definitions } : result;
      },
    };
  }

  return { create };
}

export = init;
