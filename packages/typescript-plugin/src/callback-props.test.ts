import ts from "typescript";
import { describe, expect, it } from "vitest";
import { makeVirtualContent } from "./virtual.js";

function virtualize(...scriptLines: string[]): string {
  const filename = "/Callback.rsfc";
  const input = ["<script setup lang=\"ts\">", ...scriptLines, "</script>"].join("\n");
  const result = makeVirtualContent(filename, () => input);
  expect(result).toBeDefined();
  const { diagnostics } = ts.transpileModule(result!, {
    fileName: "Callback.tsx",
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve },
  });
  expect(diagnostics).toEqual([]);
  expect(result).not.toContain("defineProps");
  return result!;
}

describe("virtual defineProps callback types", () => {
  it("preserves a single-line callback parameter", () => {
    const result = virtualize("const props = defineProps<{ onClick: (count: number) => void }>()");
    expect(result).toContain("Component(props: { onClick: (count: number) => void })");
  });

  it("keeps a line break after an arrow from becoming a property separator", () => {
    const result = virtualize(
      "const { onClick, disabled } = defineProps<{",
      "  onClick: (count: number) =>",
      "    Promise<Array<number>>",
      "  disabled?: boolean",
      "}>()",
      "const label = 'click'",
    );
    expect(result).toContain(
      "{ onClick, disabled }: { onClick: (count: number) => Promise<Array<number>>; disabled?: boolean }",
    );
    expect(result).toContain("const label = 'click'");
  });

  it("balances generics inside a generic callback type", () => {
    const result = virtualize(
      "const props = defineProps<{ onPick: <T>(item: T) => Promise<T> }>()",
    );
    expect(result).toContain("props: { onPick: <T>(item: T) => Promise<T> }");
  });
});
