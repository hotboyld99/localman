import { useEffect, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { isDarkTheme, useSettings } from '../../stores/settings-store';
import './monaco-setup';

export interface CodeEditorProps {
  value: string;
  language: string;
  onChange?(value: string): void;
  readOnly?: boolean;
  onMount?: OnMount;
  ariaLabel?: string;
}

export default function CodeEditor({ value, language, onChange, readOnly, onMount, ariaLabel }: CodeEditorProps) {
  const { theme, fontSize } = useSettings((s) => s.settings);
  const dark = useSystemAwareDark(theme);
  return (
    <Editor
      value={value}
      language={language}
      theme={dark ? 'localman-dark' : 'vs'}
      onChange={(v) => onChange?.(v ?? '')}
      onMount={onMount}
      options={{
        readOnly,
        ariaLabel,
        minimap: { enabled: false },
        fontSize,
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        wordWrap: 'on',
        renderLineHighlight: 'none',
        fixedOverflowWidgets: true,
      }}
    />
  );
}

/** Re-renders when the OS switches between light and dark while the theme is "system". */
function useSystemAwareDark(theme: Parameters<typeof isDarkTheme>[0]): boolean {
  const [, bump] = useState(0);
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => bump((n) => n + 1);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);
  return isDarkTheme(theme);
}
