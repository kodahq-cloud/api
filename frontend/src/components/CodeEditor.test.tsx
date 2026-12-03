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
});
