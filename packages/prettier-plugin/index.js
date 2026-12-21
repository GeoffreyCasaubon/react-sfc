import { parse } from "@g-casau/rsfc-core";
import prettier from "prettier";

const formatOptions = [
  "printWidth", "tabWidth", "useTabs", "semi", "singleQuote", "quoteProps",
  "jsxSingleQuote", "trailingComma", "bracketSpacing", "bracketSameLine",
  "arrowParens", "singleAttributePerLine",
];

function parserFor(block) {
  if (block.kind === "template") return "babel-ts";
  if (block.kind === "style") {
    const lang = block.lang ?? "css";
    return ["css", "scss", "less"].includes(lang) ? lang : undefined;
  }
  const lang = block.lang ?? "ts";
  if (lang === "ts" || lang === "tsx" || lang === "typescript") return "typescript";
  if (lang === "js" || lang === "jsx" || lang === "javascript") return "babel";
}

async function formatBlocks(text, options) {
  if (options.rangeStart > 0 || options.rangeEnd < text.length) return text;
  const descriptor = parse(text, { filename: options.filepath ?? "component.rsfc" });
  if (descriptor.errors.length) return text;

  const blocks = [descriptor.script, descriptor.scriptSetup, descriptor.template,
    descriptor.clientScript, ...descriptor.styles].filter(Boolean).sort(
      (a, b) => b.loc.start.offset - a.loc.start.offset,
    );
  const settings = Object.fromEntries(formatOptions
    .filter(key => options[key] !== undefined).map(key => [key, options[key]]));
  let result = text;
  try {
    for (const block of blocks) {
      const parser = parserFor(block);
      if (!parser || !block.content.trim()) continue;
      const template = block.kind === "template";
      const prefix = "const __rsfc_template__ = ";
      const content = template ? prefix + "(\n" + block.content + "\n);" : block.content;
      let formatted = (await prettier.format(content, {
        ...settings, parser, endOfLine: "lf",
        ...(template && { semi: true }),
      })).trimEnd();
      if (template) {
        // Format the body as a TSX expression, not a program: Prettier can
        // otherwise insert an ASI guard before a standalone JSX statement.
        if (!formatted.startsWith(prefix) || !formatted.endsWith(";")) return text;
        formatted = formatted.slice(prefix.length, -1);
      }
      const start = block.loc.start.offset;
      const end = block.loc.end.offset;
      result = result.slice(0, start) + "\n" + formatted + "\n" + result.slice(end);
    }
  } catch {
    // A component can be incomplete during save. Do not mix formatted and
    // unformatted sections when one of the supported blocks is invalid.
    return text;
  }
  return result;
}

export const languages = [{ name: "RSFC", parsers: ["rsfc"], extensions: [".rsfc"], vscodeLanguageIds: ["rsfc"] }];
export const parsers = {
  rsfc: {
    astFormat: "rsfc-formatted",
    async parse(text, options) {
      return { start: 0, end: text.length, text: await formatBlocks(text, options) };
    },
    locStart: node => node.start,
    locEnd: node => node.end,
  },
};
export const printers = { "rsfc-formatted": { print: path => path.getValue().text } };
