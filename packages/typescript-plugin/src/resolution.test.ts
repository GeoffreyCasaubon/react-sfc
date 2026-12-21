import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { installRsfcModuleResolution, type ResolutionHost } from "./resolution.js";

const file = (name: string) => resolve("resolution-fixture", name).replace(/\\/g, "/");
const parent = file("src/app.tsx");
const component = file("Counter.rsfc");
const names = ["../Counter.rsfc", "./missing.rsfc", "@/Counter.rsfc", "./util", "./has-shim.rsfc"];
const normal = { resolvedFileName: file("src/util.ts"), extension: ts.Extension.Ts };
const shim = { resolvedFileName: file("src/has-shim.d.rsfc.ts"), extension: ts.Extension.Dts };

describe("RSFC module resolution", () => {
  it("keeps modern TypeScript resolutions and metadata while adding an existing relative RSFC", () => {
    const results = [
      { resolvedModule: undefined, failedLookupLocations: [component + ".ts"] },
      { resolvedModule: undefined },
      { resolvedModule: undefined },
      { resolvedModule: normal },
      { resolvedModule: shim },
    ];
    const host: ResolutionHost = { resolveModuleNameLiterals: () => results };
    const source = ts.createSourceFile(parent, "", ts.ScriptTarget.Latest);
    installRsfcModuleResolution(host, ts, (name) => name === component);

    const actual = host.resolveModuleNameLiterals!(
      names.map((name) => ts.factory.createStringLiteral(name)),
      parent, undefined, {}, source, undefined,
    );
    expect(actual[0]).toEqual({
      ...results[0],
      resolvedModule: {
        resolvedFileName: component + ".__rsfc__.tsx",
        extension: ts.Extension.Tsx,
        isExternalLibraryImport: false,
      },
    });
    for (let i = 1; i < results.length; i++) expect(actual[i]).toBe(results[i]);
  });

  it("supports legacy resolution hosts and keeps missing files unresolved", () => {
    const host: ResolutionHost = {
      resolveModuleNames: () => [undefined, undefined, undefined, normal, shim],
    };
    installRsfcModuleResolution(host, ts, (name) => name === component);

    const actual = host.resolveModuleNames!(names, parent, undefined, undefined, {});
    expect(actual[0]?.resolvedFileName).toBe(component + ".__rsfc__.tsx");
    expect(actual.slice(1)).toEqual([undefined, undefined, normal, shim]);
  });
});
