import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { FindReplaceBar } from './FindReplaceBar';
import { ApiRequestItem } from '../../types/request';

describe('FindReplaceBar', () => {
  const sampleReq: ApiRequestItem = {
    id: 'req-1',
    name: 'Test Endpoint',
    protocol: 'rest',
    method: 'POST',
    url: 'https://dev.example.com/users',
    params: [],
    headers: [],
    bodyType: 'json',
    bodyContent: '{"env":"dev.example.com"}',
    body: { type: 'json', raw: '{"env":"dev.example.com"}', json: '{"env":"dev.example.com"}' },
  };

  it('renders checkboxes, highlights matches, and replaces only checked items', () => {
    const onReplaceSelected = vi.fn();
    render(
      <FindReplaceBar
        isOpen={true}
        showReplace={true}
        onToggleReplace={vi.fn()}
        onClose={vi.fn()}
        currentRequest={sampleReq}
        allRequests={[sampleReq]}
        onSelectMatch={vi.fn()}
        onReplaceSelected={onReplaceSelected}
        onSwitchSubtab={vi.fn()}
      />
    );

    const findInput = screen.getByTestId('find-input');
    const replaceInput = screen.getByTestId('replace-input');

    fireEvent.change(findInput, { target: { value: 'dev.example.com' } });
    fireEvent.change(replaceInput, { target: { value: 'prod.example.com' } });

    expect(screen.getByRole('dialog', { name: 'Find and Replace' })).toBeInTheDocument();
    expect(screen.getByText(/2 matches found \(2 selected\)/i)).toBeInTheDocument();

    const highlights = screen.getAllByTestId('find-match-highlight');
    expect(highlights).toHaveLength(2);
    expect(highlights[0]).toHaveTextContent('dev.example.com');
    expect(highlights[1]).toHaveTextContent('dev.example.com');

    // Uncheck the URL match so only Body (JSON) remains checked
    const urlMatchCheckbox = screen.getByLabelText('Select match in URL') as HTMLInputElement;
    expect(urlMatchCheckbox.checked).toBe(true);
    fireEvent.click(urlMatchCheckbox);
    expect(urlMatchCheckbox.checked).toBe(false);

    // Single Replace button reflects selected count (1) and no Replace All button exists
    expect(screen.queryByRole('button', { name: /replace all/i })).not.toBeInTheDocument();
    const replaceBtn = screen.getByTestId('replace-selected-btn');
    expect(replaceBtn).toHaveTextContent('Replace (1)');

    fireEvent.click(replaceBtn);
    expect(onReplaceSelected).toHaveBeenCalledTimes(1);
    const [selectedMatches, replacementText] = onReplaceSelected.mock.calls[0];
    expect(selectedMatches).toHaveLength(1);
    expect(selectedMatches[0].field).toBe('bodyRaw');
    expect(replacementText).toBe('prod.example.com');
  });
});
