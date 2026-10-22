import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { PM_TYPES } from '../../features/scripts/pm-types';

// Bundled Monaco and workers: @monaco-editor/react would otherwise load Monaco from a CDN.
self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === 'json') return new JsonWorker();
    if (label === 'html') return new HtmlWorker();
    if (label === 'javascript' || label === 'typescript') return new TsWorker();
    return new EditorWorker();
  },
};

loader.config({ monaco });

// Script editors: `pm` autocomplete, plain ES2020 (no DOM/Node globals exist in the sandbox).
monaco.typescript.javascriptDefaults.setCompilerOptions({ target: monaco.typescript.ScriptTarget.ES2020, lib: ['es2020'], allowNonTsExtensions: true });
monaco.typescript.javascriptDefaults.addExtraLib(PM_TYPES, 'file:///localman-pm.d.ts');

monaco.editor.defineTheme('localman-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [],
  colors: { 'editor.background': '#16181d', 'editorGutter.background': '#16181d' },
});

export { monaco };
