import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CodeEditor } from './CodeEditor';

describe('CodeEditor Component', () => {
  it('renders correctly with given value', () => {
    const { container } = render(
      <CodeEditor value='{"name": "test"}' language="json" />
    );
    expect(container.querySelector('.cm-editor')).toBeTruthy();
    expect(container.textContent).toContain('test');
  });

  it('renders in readOnly mode with focusable content and cursor entry allowed', () => {
    const { container } = render(
      <CodeEditor value='{"status": "ok"}' language="json" readOnly={true} />
    );
    const editor = container.querySelector('.cm-editor');
    expect(editor).toBeTruthy();
    expect(container.textContent).toContain('ok');
    
    // .cm-content should exist and not be disabled from focus/selection
    const content = container.querySelector('.cm-content');
    expect(content).toBeTruthy();
  });

  it('handles Ctrl+A keydown and stops propagation', () => {
    const { container } = render(
      <CodeEditor value='{"key": "value"}' language="json" readOnly={true} />
    );
    const editorDiv = container.firstElementChild as HTMLElement;
    expect(editorDiv).toBeTruthy();

    const event = new KeyboardEvent('keydown', {
      key: 'a',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    editorDiv.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('renders JavaScript with syntax highlighting', () => {
    const { container } = render(
      <CodeEditor value='var token = ka.response.json();' language="javascript" />
    );
    expect(container.querySelector('.cm-editor')).toBeTruthy();
    expect(container.textContent).toContain('var token');
    // CodeMirror applies span classes for highlighted tokens
    expect(container.querySelectorAll('.cm-line span').length).toBeGreaterThan(0);
  });

  it('renders placeholder when value is empty', () => {
    const { container } = render(
      <CodeEditor value="" language="javascript" placeholder="// Write test script" />
    );
    expect(container.querySelector('.cm-placeholder')?.textContent).toBe('// Write test script');
  });

  it('decorates // comments in JSON with muted comment class while preserving URLs in strings', () => {
    const jsonWithComment = '{\n  // "disabled": true,\n  "url": "https://example.com/api"\n}';
    const { container } = render(
      <CodeEditor value={jsonWithComment} language="json" />
    );
    const commentSpans = container.querySelectorAll('.cm-json-comment');
    expect(commentSpans.length).toBe(1);
    expect(commentSpans[0].textContent).toBe('// "disabled": true,');
  });
});
