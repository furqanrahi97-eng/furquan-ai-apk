import React, { useEffect, useMemo, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { openSearchPanel, searchKeymap } from '@codemirror/search';
import { setDiagnostics, lintGutter, type Diagnostic } from '@codemirror/lint';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { markdown } from '@codemirror/lang-markdown';
import { AlertCircle, Search, Sparkles, X } from 'lucide-react';
import type { DevFile } from '../../types/os';

export interface EditorDiagnosticItem {
  file: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

interface CodeEditorProps {
  files: DevFile[];
  openTabs: string[];
  activePath: string;
  dirtyPaths: Set<string>;
  diagnostics: EditorDiagnosticItem[];
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onChangeContent: (path: string, content: string) => void;
}

function getLanguageExtension(filePath: string) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm') || lower.endsWith('.xml')) return html();
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return css();
  if (lower.endsWith('.json')) return json();
  if (lower.endsWith('.py')) return python();
  if (lower.endsWith('.java') || lower.endsWith('.kt') || lower.endsWith('.kts')) return java();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return markdown();
  if (lower.endsWith('.tsx')) return javascript({ jsx: true, typescript: true });
  if (lower.endsWith('.ts')) return javascript({ typescript: true });
  if (lower.endsWith('.jsx')) return javascript({ jsx: true });
  return javascript();
}

export function formatCodeByPath(content: string, filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.json')) {
    try {
      return JSON.stringify(JSON.parse(content), null, 2) + '\n';
    } catch {
      return content;
    }
  }
  // Clean brace-based indentation normalization for JS/TS/CSS/Kotlin/Java/HTML
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let indent = 0;
  const formatted: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      formatted.push('');
      continue;
    }
    const startsClosing = /^[\}\]\)]/.test(trimmed) || /^<\//.test(trimmed);
    if (startsClosing) indent = Math.max(0, indent - 1);
    formatted.push('  '.repeat(indent) + trimmed);
    const opens =
      (trimmed.match(/[\{\(\[]/g) || []).length -
      (trimmed.match(/[\}\)\]]/g) || []).length;
    const htmlOpen =
      lower.endsWith('.html') &&
      /^<[a-zA-Z][^>]*>$/.test(trimmed) &&
      !/^<(?:meta|link|img|br|hr|input|!doctype)/i.test(trimmed) &&
      !/\/>$/.test(trimmed) &&
      !/<\/[a-zA-Z]+>$/.test(trimmed);
    if (opens > 0 || htmlOpen) {
      indent += Math.max(1, opens > 0 ? opens : 1);
    } else if (opens < 0 && !startsClosing) {
      indent = Math.max(0, indent + opens);
    }
  }
  return formatted.join('\n').replace(/\n{3,}/g, '\n\n');
}

const furquanTheme = EditorView.theme({
  '&': {
    backgroundColor: '#05050A',
    color: '#E2E8F0',
    height: '100%',
    fontSize: '12.5px',
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
  '.cm-scroller': { overflow: 'auto', lineHeight: '1.6' },
  '.cm-gutters': {
    backgroundColor: '#070A12',
    color: '#475569',
    borderRight: '1px solid rgba(255,255,255,0.06)',
  },
  '.cm-activeLineGutter': { backgroundColor: 'rgba(0, 240, 255, 0.08)', color: '#00F0FF' },
  '.cm-activeLine': { backgroundColor: 'rgba(0, 240, 255, 0.04)' },
  '.cm-cursor': { borderLeftColor: '#00F0FF' },
  '.cm-selectionBackground, ::selection': { backgroundColor: 'rgba(0, 136, 255, 0.35)' },
});

export const CodeEditor: React.FC<CodeEditorProps> = ({
  files,
  openTabs,
  activePath,
  dirtyPaths,
  diagnostics,
  onSelectTab,
  onCloseTab,
  onChangeContent,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompartmentRef = useRef(new Compartment());
  const lastLangPathRef = useRef<string>('');
  const activePathRef = useRef(activePath);
  const onChangeRef = useRef(onChangeContent);

  activePathRef.current = activePath;
  onChangeRef.current = onChangeContent;

  const activeFile = useMemo(
    () => files.find((f) => f.path === activePath) ?? files[0],
    [files, activePath]
  );

  const fileDiagnostics = useMemo(
    () =>
      diagnostics.filter(
        (d) =>
          activeFile &&
          (d.file === activeFile.path || d.file.endsWith(`/${activeFile.path}`) || activeFile.path.endsWith(`/${d.file}`))
      ),
    [diagnostics, activeFile]
  );

  // Initialize CodeMirror instance once
  useEffect(() => {
    if (!hostRef.current) return;
    const initPath = activeFile?.path ?? 'index.html';
    lastLangPathRef.current = initPath;
    const state = EditorState.create({
      doc: activeFile?.content ?? '',
      extensions: [
        basicSetup,
        oneDark,
        furquanTheme,
        lintGutter(),
        keymap.of([indentWithTab, ...searchKeymap]),
        langCompartmentRef.current.of(getLanguageExtension(initPath)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(activePathRef.current, update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Sync active tab content & language extension without tearing down editor
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeFile) return;

    const currentDoc = view.state.doc.toString();
    const langChanged = lastLangPathRef.current !== activeFile.path;
    const contentChanged = currentDoc !== activeFile.content;

    if (!langChanged && !contentChanged) return;

    const effects = langChanged
      ? [langCompartmentRef.current.reconfigure(getLanguageExtension(activeFile.path))]
      : undefined;

    if (langChanged) {
      lastLangPathRef.current = activeFile.path;
    }

    view.dispatch({
      ...(contentChanged ? { changes: { from: 0, to: currentDoc.length, insert: activeFile.content } } : {}),
      ...(effects ? { effects } : {}),
    });
  }, [activeFile?.path, activeFile?.content]);

  // Apply real syntax / runtime error diagnostics inline in CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeFile) return;
    const doc = view.state.doc;
    const cmDiags: Diagnostic[] = fileDiagnostics.map((d) => {
      const lineNum = Math.max(1, Math.min(doc.lines, d.line || 1));
      const lineObj = doc.line(lineNum);
      const from = Math.min(lineObj.to, lineObj.from + Math.max(0, (d.column || 1) - 1));
      const to = Math.min(lineObj.to, Math.max(from + 1, lineObj.to));
      return {
        from,
        to,
        severity: d.severity,
        message: d.message,
      };
    });
    view.dispatch(setDiagnostics(view.state, cmDiags));
  }, [fileDiagnostics, activeFile?.path]);

  const lineCount = (activeFile?.content ?? '').split('\n').length;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#05050A]">
      {/* Multi-File Tabs */}
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0B0F17] shrink-0">
        <div className="flex items-center overflow-x-auto no-scrollbar min-w-0">
          {openTabs.map((tabPath) => {
            const active = tabPath === activeFile?.path;
            const dirty = dirtyPaths.has(tabPath);
            const hasErr = diagnostics.some((d) => d.file === tabPath && d.severity === 'error');
            const label = tabPath.split('/').pop() || tabPath;
            return (
              <div
                key={tabPath}
                className={`group flex items-center gap-1.5 px-3 py-2 border-r border-white/[0.06] text-[11px] font-mono cursor-pointer shrink-0 transition-colors ${
                  active
                    ? 'bg-[#05050A] text-[#00F0FF] border-b-2 border-b-[#00F0FF]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.03]'
                }`}
                onClick={() => onSelectTab(tabPath)}
                title={tabPath}
              >
                <span className={hasErr ? 'text-[#FF2A5F]' : ''}>{label}</span>
                {dirty && <span className="text-[#FFB800]" title="Unsaved edit">●</span>}
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tabPath);
                    }}
                    aria-label={`Close ${label}`}
                    className="opacity-60 hover:opacity-100 hover:text-[#FF2A5F] ml-0.5 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Toolbar: Find & Replace, Format, Stats */}
        <div className="flex items-center gap-1.5 px-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (viewRef.current) {
                viewRef.current.focus();
                openSearchPanel(viewRef.current);
              }
            }}
            title="Search & Replace (Ctrl/Cmd+F)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#94A3B8] hover:text-[#00F0FF] hover:bg-white/[0.05] cursor-pointer"
          >
            <Search className="w-3 h-3" />
            <span className="hidden sm:inline">Find</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!activeFile) return;
              const next = formatCodeByPath(activeFile.content, activeFile.path);
              onChangeContent(activeFile.path, next);
            }}
            title="Format active file indentation"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#94A3B8] hover:text-[#00F0FF] hover:bg-white/[0.05] cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span className="hidden sm:inline">Format</span>
          </button>

          <span className="hidden md:inline text-[10px] font-mono text-[#64748B] tabular-nums pl-1">
            {lineCount}L
          </span>
        </div>
      </div>

      {/* Diagnostic Banner for active file */}
      {fileDiagnostics.length > 0 && (
        <div className="px-3 py-1.5 bg-[#FF2A5F]/10 border-b border-[#FF2A5F]/30 flex items-center gap-2 text-[11px] font-mono text-[#FDA4AF] shrink-0">
          <AlertCircle className="w-3.5 h-3.5 text-[#FF2A5F] shrink-0" />
          <span className="truncate">
            Line {fileDiagnostics[0].line}: {fileDiagnostics[0].message}
          </span>
        </div>
      )}

      {/* CodeMirror 6 Mount */}
      <div ref={hostRef} className="flex-1 min-h-0 overflow-hidden" />
    </div>
  );
};
