import React, { useEffect, useRef } from 'react';
import { EditorView, Decoration, DecorationSet, ViewPlugin, ViewUpdate, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { EditorState, Compartment, RangeSetBuilder } from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { selectAll } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { useWorkspaceAccess } from '../contexts/WorkspaceAccess';

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: 'json' | 'xml' | 'text' | 'html' | 'javascript';
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  minHeight?: string;
  height?: string;
}

const getLanguageExtension = (lang: string) => {
  switch (lang) {
    case 'json':
      return [json(), jsonCommentHighlighter];
    case 'xml':
    case 'html':
      return xml();
    case 'javascript':
      return javascript();
    default:
      return [];
  }
};

const darkHighlightStyle = HighlightStyle.define([
  { tag: t.propertyName, color: '#93C5FD' }, // JSON keys / object properties
  { tag: t.string, color: '#FBBF24' }, // Strings
  { tag: t.number, color: '#34D399' }, // Numbers
  { tag: t.bool, color: '#60A5FA', fontWeight: 'bold' }, // Booleans (true, false)
  { tag: t.null, color: '#60A5FA', fontWeight: 'bold' }, // null
  { tag: t.keyword, color: '#60A5FA' },
  { tag: t.operator, color: '#9CA3AF' },
  { tag: t.punctuation, color: '#9CA3AF' },
  { tag: t.bracket, color: '#9CA3AF' },
  { tag: t.tagName, color: '#60A5FA', fontWeight: 'bold' }, // XML/HTML tags
  { tag: t.attributeName, color: '#93C5FD' }, // XML attribute names
  { tag: t.attributeValue, color: '#FBBF24' }, // XML attribute values
  { tag: t.comment, color: '#6B7280' },
]);

const lightHighlightStyle = HighlightStyle.define([
  { tag: t.propertyName, color: '#0550ae' }, // JSON keys / object properties
  { tag: t.string, color: '#a31515' }, // Strings
  { tag: t.number, color: '#098658' }, // Numbers
  { tag: t.bool, color: '#005cc5', fontWeight: 'bold' }, // Booleans (true, false)
  { tag: t.null, color: '#005cc5', fontWeight: 'bold' }, // null
  { tag: t.keyword, color: '#005cc5' },
  { tag: t.operator, color: '#383a42' },
  { tag: t.punctuation, color: '#383a42' },
  { tag: t.bracket, color: '#383a42' },
  { tag: t.tagName, color: '#800000', fontWeight: 'bold' }, // XML/HTML tags
  { tag: t.attributeName, color: '#cf222e' }, // XML attribute names
  { tag: t.attributeValue, color: '#0a3069' }, // XML attribute values
  { tag: t.comment, color: '#6e7781' },
  { tag: t.function(t.variableName), color: '#8250df' },
  { tag: t.definition(t.variableName), color: '#953800' },
  { tag: t.regexp, color: '#116329' },
]);

const getThemeExtensions = (isDark: boolean) =>
  isDark
    ? [oneDark, syntaxHighlighting(darkHighlightStyle)]
    : [syntaxHighlighting(lightHighlightStyle)];

const customTheme = EditorView.theme({
  '&': {
    height: '100%',
    maxHeight: '100%',
    fontSize: '12px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    backgroundColor: 'rgb(var(--color-surface-container-lowest))',
    color: 'rgb(var(--color-on-surface))',
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'inherit',
    lineHeight: '1.6',
  },
  '.cm-content': {
    padding: '8px 0',
    caretColor: 'rgb(var(--color-on-surface))',
  },
  '.cm-gutters': {
    backgroundColor: 'rgb(var(--color-surface-container-low))',
    color: 'rgb(var(--color-on-surface-variant) / 0.65)',
    borderRight: '1px solid rgb(var(--color-outline-variant))',
    paddingRight: '6px',
    userSelect: 'none',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'rgb(var(--color-surface-container-high) / 0.6)',
    color: 'rgb(var(--color-primary))',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgb(var(--color-surface-container-high) / 0.35)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'rgb(var(--color-primary) / 0.22) !important',
  },
  '.cm-placeholder': {
    color: 'rgb(var(--color-on-surface-variant) / 0.5)',
  },
  '.cm-json-comment, .cm-json-comment *': {
    color: 'rgb(var(--color-on-surface-variant) / 0.5) !important',
    fontWeight: 'normal !important',
    fontStyle: 'italic',
    opacity: '0.75',
  },
});

const jsonCommentMark = Decoration.mark({ class: 'cm-json-comment' });

function buildJsonCommentDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const text = view.state.doc.toString();
  let inString = false;
  let escaped = false;
  let inBlockComment = false;
  let blockCommentStart = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inBlockComment) {
      if (ch === '*' && text[i + 1] === '/') {
        builder.add(blockCommentStart, i + 2, jsonCommentMark);
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"' || ch === '\n' || ch === '\r') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '/' && text[i + 1] === '/') {
      const lineEnd = text.indexOf('\n', i);
      const end = lineEnd === -1 ? text.length : lineEnd;
      builder.add(i, end, jsonCommentMark);
      i = end;
      continue;
    }

    if (ch === '/' && text[i + 1] === '*') {
      inBlockComment = true;
      blockCommentStart = i;
      i++;
    }
  }

  if (inBlockComment) {
    builder.add(blockCommentStart, text.length, jsonCommentMark);
  }

  return builder.finish();
}

const jsonCommentHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildJsonCommentDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildJsonCommentDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  }
);

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  language = 'json',
  readOnly = false,
  placeholder = '',
  className = '',
  minHeight = '180px',
  height,
}) => {
  const access = useWorkspaceAccess();
  const effectiveReadOnly = readOnly || access.readOnly;
  const containerRef = useRef<HTMLDivElement>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const langCompartmentRef = useRef<Compartment>(new Compartment());
  const readOnlyCompartmentRef = useRef<Compartment>(new Compartment());
  const themeCompartmentRef = useRef<Compartment>(new Compartment());
  const placeholderCompartmentRef = useRef<Compartment>(new Compartment());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!containerRef.current) return;

    const isDark = document.documentElement.classList.contains('dark');

    const startState = EditorState.create({
      doc: value || '',
      extensions: [
        basicSetup,
        themeCompartmentRef.current.of(getThemeExtensions(isDark)),
        customTheme,
        langCompartmentRef.current.of(getLanguageExtension(language)),
        readOnlyCompartmentRef.current.of(EditorState.readOnly.of(effectiveReadOnly)),
        placeholderCompartmentRef.current.of(placeholder ? cmPlaceholder(placeholder) : []),
        keymap.of([
          {
            key: 'Mod-a',
            run: (view) => {
              selectAll(view);
              return true;
            },
          },
        ]),
        EditorView.domEventHandlers({
          keydown: (event, view) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
              selectAll(view);
              event.preventDefault();
              event.stopPropagation();
              return true;
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChangeRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: containerRef.current,
    });

    editorViewRef.current = view;

    const observer = new MutationObserver(() => {
      const darkNow = document.documentElement.classList.contains('dark');
      view.dispatch({
        effects: themeCompartmentRef.current.reconfigure(getThemeExtensions(darkNow)),
      });
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      observer.disconnect();
      view.destroy();
      editorViewRef.current = null;
    };
  }, []);

  // Update language when prop changes
  useEffect(() => {
    if (!editorViewRef.current) return;
    editorViewRef.current.dispatch({
      effects: langCompartmentRef.current.reconfigure(getLanguageExtension(language)),
    });
  }, [language]);

  // Update readOnly when prop changes
  useEffect(() => {
    if (!editorViewRef.current) return;
    editorViewRef.current.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(EditorState.readOnly.of(effectiveReadOnly)),
    });
  }, [effectiveReadOnly]);

  // Update placeholder when prop changes
  useEffect(() => {
    if (!editorViewRef.current) return;
    editorViewRef.current.dispatch({
      effects: placeholderCompartmentRef.current.reconfigure(placeholder ? cmPlaceholder(placeholder) : []),
    });
  }, [placeholder]);

  // Sync value when prop changes from outside without losing cursor if same
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (value !== currentDoc) {
      view.dispatch({
        changes: {
          from: 0,
          to: currentDoc.length,
          insert: value || '',
        },
      });
    }
  }, [value]);

  return (
    <div
      ref={containerRef}
      onClick={() => {
        if (editorViewRef.current && !editorViewRef.current.hasFocus) {
          editorViewRef.current.focus();
        }
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          e.stopPropagation();
          if (editorViewRef.current) {
            selectAll(editorViewRef.current);
            e.preventDefault();
          }
        }
      }}
      className={`overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest ${className}`}
      style={{ minHeight: height ? undefined : minHeight, height: height || undefined }}
    />
  );
};
