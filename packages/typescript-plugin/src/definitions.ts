import { parse } from "@g-casau/rsfc-core";
import type tsServer from "typescript/lib/tsserverlibrary";
import { VIRTUAL_EXT } from "./resolution.js";

interface Destination {
  fileName: string;
  /** Span of a verbatim script, if the virtual file exactly mirrors one. */
  verbatim?: { start: number; length: number };
  /** A real source position for generated symbols with no authored counterpart. */
  fallback: number;
}

/** Translate only in-memory RSFC definition targets; never touch caller spans. */
export function mapRsfcDefinitions(
  definitions: readonly tsServer.DefinitionInfo[] | undefined,
  readSource: (fileName: string) => string | undefined,
): tsServer.DefinitionInfo[] | undefined {
  if (!definitions) return undefined;
  const destinations = new Map<string, Destination | undefined>();

  function destination(fileName: string): Destination | undefined {
    if (!fileName.endsWith(".rsfc" + VIRTUAL_EXT)) return undefined;
    if (destinations.has(fileName)) return destinations.get(fileName);

    const realFile = fileName.slice(0, -VIRTUAL_EXT.length);
    const source = readSource(realFile);
    if (source === undefined) {
      destinations.set(fileName, undefined);
      return undefined;
    }

    const target: Destination = { fileName: realFile, fallback: 0 };
    try {
      const descriptor = parse(source, { filename: realFile });
      if (descriptor.script) {
        target.verbatim = {
          start: descriptor.script.loc.start.offset,
          length: descriptor.script.content.length,
        };
      }
      target.fallback = (descriptor.script ?? descriptor.scriptSetup ?? descriptor.template)?.loc.start.offset ?? 0;
    } catch {
      // Navigation can still open a real file while its source is incomplete.
    }
    destinations.set(fileName, target);
    return target;
  }

  function mapSpan(span: tsServer.TextSpan | undefined, to: Destination): tsServer.TextSpan | undefined {
    if (!span || !to.verbatim || span.start < 0 || span.length < 0 ||
        span.start + span.length > to.verbatim.length) return undefined;
    return { start: to.verbatim.start + span.start, length: span.length };
  }

  function mapPrimary(span: tsServer.TextSpan, to: Destination): tsServer.TextSpan {
    return mapSpan(span, to) ?? { start: to.fallback, length: 0 };
  }

  return definitions.map(definition => {
    const target = destination(definition.fileName);
    const original = definition.originalFileName && destination(definition.originalFileName);
    if (!target && !original) return definition;
    const mapped = { ...definition };
    if (target) {
      mapped.fileName = target.fileName;
      mapped.textSpan = mapPrimary(definition.textSpan, target);
      delete mapped.contextSpan;
      const contextSpan = mapSpan(definition.contextSpan, target);
      if (contextSpan) mapped.contextSpan = contextSpan;
    }
    if (original) {
      mapped.originalFileName = original.fileName;
      delete mapped.originalContextSpan;
      const originalContext = mapSpan(definition.originalContextSpan, original);
      if (originalContext) mapped.originalContextSpan = originalContext;
      if (definition.originalTextSpan) mapped.originalTextSpan = mapPrimary(definition.originalTextSpan, original);
    }
    return mapped;
  });
}
