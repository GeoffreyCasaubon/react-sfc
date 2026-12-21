import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { generate, parse } from "@g-casau/rsfc-core";
import { decodedMappings, TraceMap } from "@jridgewell/trace-mapping";

export interface Diagnostic {
  line: number;
  column: number;
  severity: string;
  code?: string | undefined;
  message: string;
}

interface OxlintDiagnostic {
  message: string;
  severity: string;
  code?: string | undefined;
  labels?: { span: { offset: number; length: number } }[];
}

export function lint(filename: string, config?: string): Diagnostic[] {
  const absolute = resolve(filename);
  const source = readFileSync(absolute, "utf8");
  const descriptor = parse(source, { filename: absolute });
  if (descriptor.errors.length) {
    return descriptor.errors.map(({ loc, message }) => ({
      line: loc.start.line + 1, column: loc.start.column + 1, severity: "error", code: "rsfc(parse)", message,
    }));
  }
  const { code, map } = generate(descriptor);
  const virtual = join(dirname(absolute), ".rsfc-lint-" + randomUUID() + ".tsx");
  const require = createRequire(import.meta.url);
  const binary = join(dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");
  writeFileSync(virtual, code, { flag: "wx", mode: 0o600 });
  let raw: OxlintDiagnostic[];
  try {
    const args = [binary, "--format", "json", "--no-ignore", ...(config ? ["--config", resolve(config)] : []), virtual];
    const result = spawnSync(process.execPath, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0 && result.status !== 1) throw new Error(result.stderr.trim() || "Oxlint failed to run");
    try {
      const output = JSON.parse(result.stdout) as { diagnostics: OxlintDiagnostic[] };
      if (!Array.isArray(output.diagnostics)) throw new Error("missing diagnostics");
      raw = output.diagnostics;
    } catch {
      throw new Error(result.stderr.trim() || "Oxlint did not return JSON diagnostics");
    }
  } finally {
    unlinkSync(virtual);
  }

  const utf8 = Buffer.from(code);
  const mappings = decodedMappings(new TraceMap(JSON.stringify(map)));
  const authored = [descriptor.script, descriptor.scriptSetup, descriptor.clientScript, descriptor.template];
  const lines = source.split("\n");
  return raw.flatMap(({ labels, message, severity, code: rule }) => {
    for (const { span } of labels ?? []) {
      // Oxlint gives UTF-8 byte offsets; source maps use UTF-16 code units.
      const prefix = utf8.subarray(0, span.offset).toString("utf8");
      const row = prefix.split("\n");
      const generatedColumn = row.at(-1)!.length;
      const segments = mappings[row.length - 1] ?? [];
      const anchor = segments.slice().reverse().find(segment => segment.length >= 4 && segment[0] <= generatedColumn);
      if (!anchor || anchor.length < 4) continue;
      const sourceLine = anchor[2];
      const sourceColumn = anchor[3];
      if (sourceLine === undefined || sourceColumn === undefined) continue;
      // A line can contain multiple inline blocks; only emit a verified,
      // unambiguous match inside an authored block.
      const token = utf8.subarray(span.offset, span.offset + span.length).toString("utf8").split("\n")[0]!;
      const columns = new Set<number>();
      for (const block of authored) {
        if (!block || sourceLine < block.loc.start.line || sourceLine > block.loc.end.line) continue;
        const column = sourceColumn + generatedColumn - anchor[0]
          + (sourceLine === block.loc.start.line ? block.loc.start.column : 0);
        if (sourceLine === block.loc.end.line && column + token.length > block.loc.end.column) continue;
        if (token && lines[sourceLine]?.startsWith(token, column)) columns.add(column);
      }
      if (columns.size !== 1) continue;
      return [{ line: sourceLine + 1, column: [...columns][0]! + 1, severity, code: rule, message }];
    }
    return [];
  });
}
