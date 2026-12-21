import { getCssModules, type CssModuleClassLocation, type RsfcDescriptor } from '@g-casau/rsfc-core';
import type * as tsSdk from 'typescript';

export interface CssModuleHover {
  start: number;
  end: number;
  rule: string;
}

interface CssModuleAccess {
  binding: tsSdk.Identifier;
  key: string;
  start: number;
  end: number;
}

function findCssModuleAccess(
  ts: typeof tsSdk, descriptor: RsfcDescriptor, offset: number,
): { access: CssModuleAccess; source: tsSdk.SourceFile } | undefined {
  const block = descriptor.template;
  if (!block || offset < block.loc.start.offset || offset >= block.loc.end.offset) return undefined;

  const prefix = 'const template = (';
  const source = ts.createSourceFile('/rsfc-template.tsx', prefix + block.content + ');', ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const delta = block.loc.start.offset - prefix.length;
  const pos = offset - delta;
  let access: CssModuleAccess | undefined;

  function visit(node: tsSdk.Node) {
    if (pos < node.getFullStart() || pos >= node.end) return;
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const property = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
      if (property && ts.isIdentifier(node.expression)
          && (ts.isIdentifier(property) && ts.isPropertyAccessExpression(node) || ts.isStringLiteralLike(property))
          && pos >= property.getStart(source) && pos < property.end) {
        access = {
          binding: node.expression, key: property.text,
          start: property.getStart(source) + delta, end: property.end + delta,
        };
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return access && { access, source };
}

export function findCssModuleHover(
  ts: typeof tsSdk, descriptor: RsfcDescriptor, offset: number,
): CssModuleHover | undefined {
  const found = findCssModuleAccess(ts, descriptor, offset);
  if (!found) return undefined;
  const { binding, key, start, end } = found.access;
  const rule = getCssModules(descriptor, { includeRules: true }).find(module => module.binding === binding.text)?.rules.get(key);
  return rule === undefined ? undefined : { start, end, rule };
}

export function findCssModuleDefinition(
  ts: typeof tsSdk, descriptor: RsfcDescriptor, offset: number,
): { start: number; end: number; targets: readonly CssModuleClassLocation[] } | undefined {
  const found = findCssModuleAccess(ts, descriptor, offset);
  if (!found) return undefined;
  const { binding, key, start, end } = found.access;
  const targets = getCssModules(descriptor, { includeRules: true })
    .find(module => module.binding === binding.text)?.locations.get(key);
  if (!targets?.length) return undefined;

  // The synthetic template has no CSS declarations. A binding resolved here
  // is local, e.g. `items.map(styles => styles.foo)`, not the module import.
  const source = found.source;
  const checker = ts.createProgram([source.fileName], {
    jsx: ts.JsxEmit.Preserve, noLib: true, noResolve: true,
  }, {
    getSourceFile: name => name === source.fileName ? source : undefined,
    getDefaultLibFileName: () => '',
    writeFile() {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    fileExists: name => name === source.fileName,
    readFile: name => name === source.fileName ? source.text : undefined,
    getCanonicalFileName: name => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  }).getTypeChecker();
  return checker.getSymbolAtLocation(binding) ? undefined : { start, end, targets };
}
