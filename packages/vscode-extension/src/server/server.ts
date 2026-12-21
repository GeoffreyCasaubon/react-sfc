import {
  CompletionItemKind,
  DiagnosticSeverity,
  InsertTextFormat,
  MarkupKind,
  SymbolKind,
  createConnection,
  createServer,
  createTypeScriptProject,
  loadTsdkByPath,
} from '@volar/language-server/node';
import type { LanguageServicePlugin } from '@volar/language-service';
import type { DocumentSymbol, FoldingRange } from 'vscode-languageserver-protocol';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import type * as tsSdk from 'typescript';
import { URI } from 'vscode-uri';
import { parse, type RsfcDescriptor, type SourceLocation } from '@g-casau/rsfc-core';
import { rsfcLanguagePlugin } from '../rsfc-language-plugin';
import { findCssModuleDefinition, findCssModuleHover } from './css-module-hover';
import { create as createVolarTypeScriptPlugin } from 'volar-service-typescript';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LocatedBlock {
  lang?: string | undefined;
  attrs: Record<string, string | true>;
  loc: SourceLocation;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function safeParse(text: string, uri: string): RsfcDescriptor | null {
  try {
    return parse(text, { filename: uri });
  } catch {
    return null;
  }
}

function findOpenTagOffset(text: string, contentStart: number): number {
  let i = contentStart - 1;
  while (i >= 0 && text[i] !== '<') i--;
  return i >= 0 ? i : contentStart;
}

function findCloseTagEnd(text: string, contentEnd: number, tagName: string): number {
  const closeTag = `</${tagName}>`;
  const idx = text.indexOf(closeTag, contentEnd);
  return idx >= 0 ? idx + closeTag.length : contentEnd;
}

function buildStyleLabel(style: LocatedBlock, index: number): string {
  const parts = ['style'];
  if (style.lang) parts.push(`lang="${style.lang}"`);
  if (style.attrs['scoped'] === true) parts.push('scoped');
  const mod = style.attrs['module'];
  if (mod !== undefined) parts.push(mod === true ? 'module' : `module="${mod}"`);
  if (index > 0) parts.push(`(${index + 1})`);
  return parts.join(' ');
}

function defaultLang(blockName: string): string {
  if (blockName === 'template') return 'tsx';
  if (blockName === 'docs') return 'markdown';
  return 'ts';
}

function formatAttrs(attrs: Record<string, string | true>): string {
  return Object.entries(attrs)
    .map(([k, v]) => (v === true ? `\`${k}\`` : `\`${k}="${v}"\``))
    .join(', ');
}

function findBlockAtOffset(
  descriptor: RsfcDescriptor,
  offset: number,
): { name: string; block: LocatedBlock } | null {
  const candidates: Array<{ name: string; block: LocatedBlock | null }> = [
    { name: 'script', block: descriptor.script },
    { name: 'script setup', block: descriptor.scriptSetup },
    { name: 'clientScript', block: descriptor.clientScript },
    { name: 'template', block: descriptor.template },
    { name: 'docs', block: descriptor.docs },
    ...descriptor.styles.map((s, i) => ({ name: buildStyleLabel(s as LocatedBlock, i), block: s as LocatedBlock })),
    ...descriptor.customBlocks.map(c => ({ name: c.tag, block: c as unknown as LocatedBlock })),
  ];

  for (const { name, block } of candidates) {
    if (!block) continue;
    if (offset >= block.loc.start.offset && offset <= block.loc.end.offset) {
      return { name, block };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Completion items
// ---------------------------------------------------------------------------

const BLOCK_TAG_COMPLETIONS = [
  { label: 'script', kind: CompletionItemKind.Snippet, detail: 'Module-level TypeScript block', insertText: 'script>\n\t$0\n</script>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'script setup', kind: CompletionItemKind.Snippet, detail: 'Component setup block', insertText: 'script setup>\n\t$0\n</script>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'template', kind: CompletionItemKind.Snippet, detail: 'JSX template (TypeScript React)', insertText: 'template>\n\t$0\n</template>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'style', kind: CompletionItemKind.Snippet, detail: 'Global CSS block', insertText: 'style>\n\t$0\n</style>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'style scoped', kind: CompletionItemKind.Snippet, detail: 'Scoped CSS block', insertText: 'style scoped>\n\t$0\n</style>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'style module', kind: CompletionItemKind.Snippet, detail: 'CSS Modules block', insertText: 'style module>\n\t$0\n</style>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'style lang="scss"', kind: CompletionItemKind.Snippet, detail: 'SCSS style block', insertText: 'style lang="scss">\n\t$0\n</style>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'clientScript', kind: CompletionItemKind.Snippet, detail: 'Browser-only script block', insertText: 'clientScript>\n\t$0\n</clientScript>', insertTextFormat: InsertTextFormat.Snippet },
  { label: 'docs', kind: CompletionItemKind.Snippet, detail: 'Markdown documentation block', insertText: 'docs>\n# ${1:ComponentName}\n\n$0\n</docs>', insertTextFormat: InsertTextFormat.Snippet },
];

const SCRIPT_ATTR_COMPLETIONS = [
  { label: 'setup', kind: CompletionItemKind.Property, insertText: 'setup', detail: 'Component setup mode' },
  { label: 'lang="ts"', kind: CompletionItemKind.Property, insertText: 'lang="ts"', detail: 'TypeScript (default)' },
  { label: 'lang="tsx"', kind: CompletionItemKind.Property, insertText: 'lang="tsx"', detail: 'TypeScript React (JSX)' },
  { label: 'lang="js"', kind: CompletionItemKind.Property, insertText: 'lang="js"', detail: 'JavaScript' },
];

const STYLE_ATTR_COMPLETIONS = [
  { label: 'scoped', kind: CompletionItemKind.Property, insertText: 'scoped', detail: 'Scope CSS to this component' },
  { label: 'module', kind: CompletionItemKind.Property, insertText: 'module', detail: 'Enable CSS Modules' },
  { label: 'lang="css"', kind: CompletionItemKind.Property, insertText: 'lang="css"', detail: 'Plain CSS (default)' },
  { label: 'lang="scss"', kind: CompletionItemKind.Property, insertText: 'lang="scss"', detail: 'SCSS (requires sass)' },
  { label: 'lang="less"', kind: CompletionItemKind.Property, insertText: 'lang="less"', detail: 'Less (requires less)' },
];

// ---------------------------------------------------------------------------
// RSFC Language Service Plugin
// ---------------------------------------------------------------------------

function getCompletions(doc: TextDocument, offset: number) {
  const text = doc.getText();
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const linePrefix = text.slice(lineStart, offset);

  const atNewTag = /^\s*<$/.test(linePrefix);
  const openTagMatch = linePrefix.match(/^\s*<(script|clientScript|style|template|docs)\b([^>]*)$/);
  if (!atNewTag && !openTagMatch) return [];

  // Do not advertise RSFC blocks/attributes for JSX tags inside a component
  // or tag-shaped input inside scripts, styles, docs or custom blocks.
  const descriptor = safeParse(text, doc.uri);
  if (descriptor && findBlockAtOffset(descriptor, offset)) return [];

  if (openTagMatch) {
    const tagName = openTagMatch[1];
    if (tagName === 'script' || tagName === 'clientScript') return SCRIPT_ATTR_COMPLETIONS;
    if (tagName === 'style') return STYLE_ATTR_COMPLETIONS;
    return [];
  }

  return BLOCK_TAG_COMPLETIONS;
}

export function createRsfcServicePlugin(ts: typeof tsSdk | undefined): LanguageServicePlugin {
  return {
    name: 'rsfc',
    capabilities: {
      completionProvider: { triggerCharacters: ['<', ' '] },
      hoverProvider: true,
      definitionProvider: true,
      documentSymbolProvider: true,
      foldingRangeProvider: true,
      diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
    },
    create(context) {
      return {
        provideCompletionItems(doc, position, _ctx, _token) {
          if (doc.languageId !== 'rsfc') return null;
          const offset = doc.offsetAt(position);
          const items = getCompletions(doc, offset);
          return items.length ? { isIncomplete: false, items } : null;
        },

        provideDefinition(doc, position) {
          if (!ts || doc.languageId !== 'rsfc') return null;
          const descriptor = safeParse(doc.getText(), doc.uri);
          if (!descriptor) return null;
          const definition = findCssModuleDefinition(ts, descriptor, doc.offsetAt(position));
          if (!definition) return null;
          const targetUri = context.decodeEmbeddedDocumentUri(URI.parse(doc.uri))?.[0].toString() ?? doc.uri;
          const range = (start: number, end: number) => ({ start: doc.positionAt(start), end: doc.positionAt(end) });
          return definition.targets.map(target => ({
            originSelectionRange: range(definition.start, definition.end),
            targetUri,
            targetRange: range(target.ruleStart, target.ruleEnd),
            targetSelectionRange: range(target.selectorStart, target.selectorEnd),
          }));
        },

        provideHover(doc, position, _token) {
          if (doc.languageId !== 'rsfc') return null;
          const descriptor = safeParse(doc.getText(), doc.uri);
          if (!descriptor) return null;
          const offset = doc.offsetAt(position);
          const cssHover = ts && findCssModuleHover(ts, descriptor, offset);
          if (cssHover) {
            // The authored rule can itself contain backticks in comments/values.
            const fence = '`'.repeat(Math.max(3, ...Array.from(cssHover.rule.matchAll(/`+/g), match => match[0].length + 1)));
            return {
              range: { start: doc.positionAt(cssHover.start), end: doc.positionAt(cssHover.end) },
              contents: { kind: MarkupKind.Markdown, value: `${fence}css\n${cssHover.rule}\n${fence}` },
            };
          }
          const found = findBlockAtOffset(descriptor, offset);
          if (!found || found.name === 'template') return null;
          const { name, block } = found;
          const lang = block.lang ?? defaultLang(name);
          const attrsStr = formatAttrs(block.attrs);
          const rows = [
            '| Property | Value |',
            '| --- | --- |',
            `| Language | \`${lang}\` |`,
            attrsStr ? `| Attributes | ${attrsStr} |` : null,
          ].filter((l): l is string => l !== null);
          return {
            contents: {
              kind: MarkupKind.Markdown,
              value: [`**RSFC \`<${name}>\` block**`, '', ...rows].join('\n'),
            },
          };
        },

        provideDocumentSymbols(doc, _token) {
          if (doc.languageId !== 'rsfc') return null;
          const descriptor = safeParse(doc.getText(), doc.uri);
          if (!descriptor) return null;
          const symbols: DocumentSymbol[] = [];
          const addSymbol = (label: string, kind: DocumentSymbol['kind'], loc: SourceLocation) => {
            const range = { start: doc.positionAt(loc.start.offset), end: doc.positionAt(loc.end.offset) };
            symbols.push({ name: label, kind, range, selectionRange: range });
          };
          if (descriptor.script) addSymbol('script', SymbolKind.Module, descriptor.script.loc);
          if (descriptor.scriptSetup) addSymbol('script setup', SymbolKind.Module, descriptor.scriptSetup.loc);
          if (descriptor.clientScript) addSymbol('clientScript', SymbolKind.Module, descriptor.clientScript.loc);
          if (descriptor.template) addSymbol('template', SymbolKind.Class, descriptor.template.loc);
          descriptor.styles.forEach((s, i) => addSymbol(buildStyleLabel(s as LocatedBlock, i), SymbolKind.Property, s.loc));
          if (descriptor.docs) addSymbol('docs', SymbolKind.File, descriptor.docs.loc);
          descriptor.customBlocks.forEach(c => addSymbol(c.tag, SymbolKind.Object, c.loc));
          return symbols;
        },

        provideFoldingRanges(doc, _token) {
          if (doc.languageId !== 'rsfc') return null;
          const text = doc.getText();
          const descriptor = safeParse(text, doc.uri);
          if (!descriptor) return null;
          const ranges: FoldingRange[] = [];
          const addFolding = (block: { loc: SourceLocation } | null, tagName: string) => {
            if (!block) return;
            const openStart = findOpenTagOffset(text, block.loc.start.offset);
            const closeEnd = findCloseTagEnd(text, block.loc.end.offset, tagName);
            const startLine = doc.positionAt(openStart).line;
            const endLine = doc.positionAt(closeEnd).line;
            if (startLine < endLine) ranges.push({ startLine, endLine });
          };
          addFolding(descriptor.script, 'script');
          addFolding(descriptor.scriptSetup, 'script');
          addFolding(descriptor.clientScript, 'clientScript');
          addFolding(descriptor.template, 'template');
          descriptor.styles.forEach(s => addFolding(s, 'style'));
          addFolding(descriptor.docs, 'docs');
          descriptor.customBlocks.forEach(c => addFolding(c, c.tag));
          return ranges;
        },

        provideDiagnostics(doc, _token) {
          if (doc.languageId !== 'rsfc') return null;
          const descriptor = safeParse(doc.getText(), doc.uri);
          if (!descriptor) return [];
          return descriptor.errors.map(err => ({
            severity: DiagnosticSeverity.Error,
            range: {
              start: doc.positionAt(err.loc.start.offset),
              end: doc.positionAt(err.loc.end.offset),
            },
            message: err.message,
            source: 'rsfc',
          }));
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

function startServer() {
  const connection = createConnection();
  const server = createServer(connection);

  connection.onInitialize(params => {
    const tsdk = (params.initializationOptions as { typescript?: { tsdk?: string } })?.typescript?.tsdk ?? '';
    const { typescript: ts, diagnosticMessages } = loadTsdkByPath(tsdk, params.locale);

    const rsfcPlugin = createRsfcServicePlugin(ts);
    const tsPlugins = ts ? createVolarTypeScriptPlugin(ts) : [];
    const project = createTypeScriptProject(ts, diagnosticMessages, ({ projectHost }) => {
      const originalGetSettings = projectHost.getCompilationSettings.bind(projectHost);
      projectHost.getCompilationSettings = () => {
        const settings = originalGetSettings();
        if (!settings.jsx) {
          return { ...settings, jsx: ts?.JsxEmit?.Preserve ?? 1 };
        }
        return settings;
      };
      return { languagePlugins: [rsfcLanguagePlugin] };
    });
    return server.initialize(params, project, [rsfcPlugin, ...tsPlugins]);
  });

  connection.onInitialized(() => server.initialized());
  connection.onShutdown(() => server.shutdown());
  connection.listen();
}

if (require.main === module) startServer();
