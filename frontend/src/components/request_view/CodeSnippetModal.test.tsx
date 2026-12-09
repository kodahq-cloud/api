import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CodeSnippetModal } from './CodeSnippetModal';
import { ApiRequestItem } from '../../types/request';

const mockRequest: ApiRequestItem = {
  id: 'req-1',
  name: 'Test Request',
  method: 'POST',
  url: 'https://api.example.com/v1/items',
  headers: [{ id: 'h-1', key: 'Content-Type', value: 'application/json', enabled: true }],
  params: [],
  pathParams: [],
  auth: { type: 'none' },
  body: {
    type: 'raw',
    raw: '{"plant_code":["K118"]}',
    rawType: 'json',
  },
};

describe('CodeSnippetModal', () => {
  it('renders generated snippet inside a readonly CodeEditor and scopes Ctrl+A to the editor', () => {
    const parentKeyDown = vi.fn();
    const { container } = render(
      <div onKeyDown={parentKeyDown}>
        <CodeSnippetModal
          isOpen={true}
          onClose={vi.fn()}
          request={mockRequest}
          activeEnvironment={null}
        />
      </div>
    );

    const cmEditor = container.querySelector('.cm-editor');
    expect(cmEditor).toBeTruthy();
    expect(cmEditor?.textContent).toContain('curl -X POST');
    expect(cmEditor?.textContent).toContain('https://api.example.com/v1/items');

    const editorContainer = cmEditor?.parentElement as HTMLElement;
    expect(editorContainer).toBeTruthy();

    const event = new KeyboardEvent('keydown', {
      key: 'a',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    editorContainer.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it('updates the snippet when selecting another language', () => {
    const { container } = render(
      <CodeSnippetModal
        isOpen={true}
        onClose={vi.fn()}
        request={mockRequest}
        activeEnvironment={null}
      />
    );

    fireEvent.click(screen.getByText('JavaScript (Fetch)'));
    const cmEditor = container.querySelector('.cm-editor');
    expect(cmEditor?.textContent).toContain('fetch(');
  });
});
