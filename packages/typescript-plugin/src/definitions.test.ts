import type ts from "typescript/lib/tsserverlibrary";
import { describe, expect, it } from "vitest";
import { mapRsfcDefinitions } from "./definitions.js";
import { VIRTUAL_EXT } from "./resolution.js";

const rsfc = "/src/Card.rsfc";
const virtual = rsfc + VIRTUAL_EXT;
function definition(fileName: string, textSpan = { start: 0, length: 0 }): ts.DefinitionInfo {
  return { fileName, textSpan, name: "Card", kind: "function" as ts.ScriptElementKind,
    containerKind: "" as ts.ScriptElementKind, containerName: "" };
}

describe("RSFC definition spans", () => {
  it("maps primary/context and original UTF-16 spans in a verbatim script", () => {
    const script = '\r\nexport default function Card() { return null; }\r\n';
    const prefix = '<docs>Component 📦</docs>\r\n<script lang="ts">';
    const content = prefix + script + '</script><template><p /></template>';
    const original = {
      ...definition(virtual, { start: script.indexOf("Card"), length: 4 }),
      contextSpan: { start: 2, length: script.length - 2 },
      originalFileName: virtual,
      originalTextSpan: { start: script.indexOf("Card"), length: 4 },
      originalContextSpan: { start: 0, length: script.length },
    };
    const reads: string[] = [];
    const [mapped] = mapRsfcDefinitions([original], fileName => {
      reads.push(fileName);
      return fileName === rsfc ? content : undefined;
    })!;
    expect(reads).toEqual([rsfc]);
    expect(mapped).toEqual({
      ...original,
      fileName: rsfc,
      textSpan: { start: content.indexOf("Card"), length: 4 },
      contextSpan: { start: prefix.length + 2, length: script.length - 2 },
      originalFileName: rsfc,
      originalTextSpan: { start: content.indexOf("Card"), length: 4 },
      originalContextSpan: { start: prefix.length, length: script.length },
    });
    expect(original.fileName).toBe(virtual);
  });

  it("opens the actual setup block without guessing generated symbol offsets", () => {
    const prefix = "<docs>Card</docs><script setup>";
    const source = prefix + 'const value = 42;</script><template><p /></template>';
    const mapping = mapRsfcDefinitions([{
      ...definition(virtual, { start: 47, length: 9 }),
      contextSpan: { start: 22, length: 130 },
    }], () => source);
    expect(mapping).toEqual([definition(rsfc, { start: prefix.length, length: 0 })]);
  });

  it("does not read or remap ordinary definition targets", () => {
    const normal = definition("/src/ordinary.ts", { start: 12, length: 5 });
    const similarlyNamed = definition("/src/authored.__rsfc__.tsx");
    const read = () => { throw new Error("unexpected source lookup"); };
    expect(mapRsfcDefinitions([normal, similarlyNamed], read)?.[0]).toBe(normal);
    expect(mapRsfcDefinitions([normal, similarlyNamed], read)?.[1]).toBe(similarlyNamed);
    expect(mapRsfcDefinitions(undefined, read)).toBeUndefined();
  });
});
