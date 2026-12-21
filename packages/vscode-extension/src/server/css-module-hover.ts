import { getCssModules, type RsfcDescriptor } from '@g-casau/rsfc-core';
import type * as tsSdk from 'typescript';

export interface CssModuleHover {
  start: number;
  end: number;
  rule: string;
}

export function findCssModuleHover(
  ts: typeof tsSdk, descriptor: RsfcDescriptor, offset: number,
): CssModuleHover | undefined {
  const block = descriptor.template;
  if (!block || offset < block.loc.start.offset || offset >= block.loc.end.offset) return undefined;

  const prefix = 'const template = (';
  const source = ts.createSourceFile('rsfc-template.tsx', prefix + block.content + ');', ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const delta = block.loc.start.offset - prefix.length;
  const pos = offset - delta;
  let access: { binding: string; key: string; start: number; end: number } | undefined;

  function visit(node: tsSdk.Node) {
    if (pos < node.getFullStart() || pos >= node.end) return;
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const property = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
      if (property && ts.isIdentifier(node.expression)
          && (ts.isIdentifier(property) && ts.isPropertyAccessExpression(node) || ts.isStringLiteralLike(property))
          && pos >= property.getStart(source) && pos < property.end) {
        access = {
          binding: node.expression.text, key: property.text,
          start: property.getStart(source) + delta, end: property.end + delta,
        };
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!access) return undefined;
  const { binding, key, start, end } = access;
  const rule = getCssModules(descriptor, { includeRules: true }).find(module => module.binding === binding)?.rules.get(key);
  return rule === undefined ? undefined : { start, end, rule };
}
