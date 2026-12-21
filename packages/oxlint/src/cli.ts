#!/usr/bin/env node
import { lint } from "./lint.js";

const help = "Usage: rsfc-oxlint [--config <path>] <file.rsfc>...";
try {
  const files: string[] = [];
  let config: string | undefined;
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(help);
  } else {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!;
      if (arg === "--config") {
        config = args[++i];
        if (!config || config.startsWith("-")) throw new Error("Expected a configuration path");
      } else if (arg.startsWith("-") || !arg.endsWith(".rsfc")) {
        throw new Error("Only explicit .rsfc files are supported. " + help);
      } else {
        files.push(arg);
      }
    }
    if (!files.length) throw new Error(help);
    for (const file of files) {
      for (const item of lint(file, config)) {
        console.log(file + ":" + item.line + ":" + item.column + ": " + item.severity + " " + (item.code ?? "") + " " + item.message);
        if (item.severity === "error") process.exitCode = 1;
      }
    }
  }
} catch (error) {
  console.error("rsfc-oxlint: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
