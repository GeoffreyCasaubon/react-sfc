import { createLanguage } from '@volar/language-core';
import { createLanguageService, type LanguageServicePlugin } from '@volar/language-service';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { URI } from 'vscode-uri';

import { rsfcLanguagePlugin } from '../rsfc-language-plugin';
import { createRsfcServicePlugin } from './server';

function openFixture(plugins: LanguageServicePlugin[] = []) {
  const uri = URI.parse('file:///Component.rsfc');
  const language = createLanguage<URI>([rsfcLanguagePlugin], new Map(), () => {});
  const service = createLanguageService(language, [createRsfcServicePlugin(ts), ...plugins], {
    workspaceFolders: [URI.parse('file:///')],
  }, {});
  return {
    uri,
    service,
    edit(text: string) {
      language.scripts.set(uri, ts.ScriptSnapshot.fromString(text), 'rsfc');
    },
  };
}

describe('RSFC source-level features through Volar', () => {
  it('offers block snippets on a real less-than trigger at the end of the source', async () => {
    const f = openFixture();
    try {
      f.edit('  <');
      const result = await f.service.getCompletionItems(f.uri, { line: 0, character: 3 }, {
        triggerKind: 2, triggerCharacter: '<',
      });
      expect(result.items.map(item => item.label)).toEqual(expect.arrayContaining(['script setup', 'template', 'style module']));
      expect(result.items.find(item => item.label === 'template')?.insertText).toBe('template>\n\t$0\n</template>');
    } finally {
      f.service.dispose();
    }
  });

  it('does not pollute a JSX tag completion with RSFC block snippets', async () => {
    const provider: LanguageServicePlugin = {
      name: 'test-jsx-provider',
      capabilities: { completionProvider: { triggerCharacters: ['<'] } },
      create: () => ({
        provideCompletionItems: doc => doc.languageId === 'typescriptreact'
          ? { isIncomplete: false, items: [{ label: 'View' }] } : null,
      }),
    };
    const f = openFixture([provider]);
    try {
      f.edit('<template>\n  <\n</template>\n<style module>.card {}</style>');
      const result = await f.service.getCompletionItems(f.uri, { line: 1, character: 3 }, {
        triggerKind: 2, triggerCharacter: '<',
      });
      expect(result.items.map(item => item.label)).toEqual(['View']);

      // This time there is no embedded completion provider for the cursor;
      // the RSFC source provider itself must also decline the JSX input.
      const withoutJsx = openFixture();
      try {
        withoutJsx.edit('<template>\n  <\n</template>');
        const empty = await withoutJsx.service.getCompletionItems(withoutJsx.uri, { line: 1, character: 3 });
        expect(empty.items).toEqual([]);
      } finally {
        withoutJsx.service.dispose();
      }
    } finally {
      f.service.dispose();
    }
  });

  it('maps parser diagnostics exactly once and clears them when the source is repaired', async () => {
    const f = openFixture();
    try {
      f.edit('\n<template>text');
      const reports = await f.service.getDiagnostics(f.uri);
      expect(reports).toEqual([expect.objectContaining({
        source: 'rsfc',
        message: 'Missing closing tag </template>',
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 10 } },
      })]);
      f.edit('\n<template><p>text</p></template>');
      expect(await f.service.getDiagnostics(f.uri)).toEqual([]);
    } finally {
      f.service.dispose();
    }
  });

  it('does not route TypeScript diagnostics through the source identity map', async () => {
    // Report on both snapshots so the test would see a duplicate if the raw
    // document were able to forward diagnostics owned by the TSX provider.
    const provider: LanguageServicePlugin = {
      name: 'test-typescript-provider',
      capabilities: { diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false } },
      create: () => ({
        provideDiagnostics: () => [{
          source: 'ts',
          message: 'Type error',
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
        }],
      }),
    };
    const f = openFixture([provider]);
    try {
      f.edit('<script>const a: number = "str";</script>');
      const reports = await f.service.getDiagnostics(f.uri);
      expect(reports).toEqual([expect.objectContaining({
        source: 'ts',
        range: { start: { line: 0, character: 8 }, end: { line: 0, character: 9 } },
      })]);
    } finally {
      f.service.dispose();
    }
  });
});


describe('CSS Module definitions through Volar', () => {
  function position(source: string, offset: number) {
    const lines = source.slice(0, offset).split('\n');
    return { line: lines.length - 1, character: lines[lines.length - 1]!.length };
  }

  function check(source: string, target: string) {
    const f = openFixture();
    f.edit(source);
    const index = source.indexOf(target);
    return f.service.getDefinition(f.uri, position(source, index + 1))
      .finally(() => f.service.dispose());
  }

  it('links an alias to the exact authored selector and complete rule in the same file', async () => {
    const source = '<template><p className={styles.myCard}/></template>\r\n' +
      '<style module>\r\n/* not .my-card */\r\n@media (hover: hover) { .primary, .my-card:hover { color: red; } }\r\n</style>';
    const result = await check(source, 'myCard');
    const selector = source.lastIndexOf('.my-card');
    const ruleStart = source.indexOf('.primary');
    const ruleEnd = source.indexOf('} }') + 1;
    expect(result).toEqual([expect.objectContaining({
      targetUri: 'file:///Component.rsfc',
      targetSelectionRange: { start: position(source, selector), end: position(source, selector + '.my-card'.length) },
      targetRange: { start: position(source, ruleStart), end: position(source, ruleEnd) },
    })]);
  });

  it('supports named modules, bracket keys, and multiple authored rule matches', async () => {
    const source = '<template><p className={theme["foo-bar"] + theme.fooBar}/></template>\n' +
      '<style module="theme">.foo-bar { color: blue; } .fooBar { color: red; } .foo-bar:hover { color: green; }</style>';
    const bracket = await check(source, '"foo-bar"');
    expect(bracket?.map(link => link.targetSelectionRange.start).sort((a, b) => a.line - b.line || a.character - b.character)).toEqual([
      position(source, source.indexOf('.foo-bar')),
      position(source, source.lastIndexOf('.foo-bar')),
    ]);
    const dot = await check(source, 'fooBar');
    expect(dot?.map(link => link.targetSelectionRange.start)).toEqual([position(source, source.lastIndexOf('.fooBar'))]);
  });

  it('uses the authored spelling for an escaped selector', async () => {
    const selector = String.raw`.foo\:bar`;
    const source = '<template><p className={styles["foo:bar"]}/></template><style module>' +
      selector + '{color:red}</style>';
    const result = await check(source, '"foo:bar"');
    const start = source.indexOf(selector);
    expect(result?.map(link => link.targetSelectionRange)).toEqual([
      { start: position(source, start), end: position(source, start + selector.length) },
    ]);
  });

  it('does not invent definitions for unknown keys, raw preprocessors, or local shadows', async () => {
    const missing = '<template><p className={styles.unknown}/></template><style module>.known{}</style>';
    expect(await check(missing, 'unknown')).toEqual([]);
    const sass = '<template><p className={styles.known}/></template><style module lang="scss">.known{}</style>';
    expect(await check(sass, 'known')).toEqual([]);
    const shadow = '<template><p>{rows.map(styles => <i className={styles.known}/>)}</p></template><style module>.known{}</style>';
    expect(await check(shadow, 'known')).toEqual([]);
  });
});
