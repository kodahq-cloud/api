import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestBodyTab } from './RequestBodyTab';
import { RequestBuilderPane } from './RequestBuilderPane';
import { ApiRequestItem } from '../../types/request';

describe('RequestBodyTab & RequestBuilderPane JSON body selection', () => {
  it('selects raw + JSON and displays JSON payload when body.type is json', () => {
    const onChange = vi.fn();
    render(
      <RequestBodyTab
        body={{ type: 'json', raw: '{"name":"Alice"}', json: '{"name":"Alice"}' }}
        activeEnvironment={null}
        onChange={onChange}
        onHoverVar={vi.fn()}
      />
    );

    const rawRadio = screen.getByRole('radio', { name: 'raw' }) as HTMLInputElement;
    const noneRadio = screen.getByRole('radio', { name: 'none' }) as HTMLInputElement;
    expect(rawRadio.checked).toBe(true);
    expect(noneRadio.checked).toBe(false);

    const formatSelect = screen.getByRole('combobox') as HTMLSelectElement;
    expect(formatSelect.value).toBe('json');
    expect(screen.getByText(/Raw Payload/i)).toBeInTheDocument();
  });

  it('switches to raw + JSON when clicking Body tab on a request with bodyType json', () => {
    const req: ApiRequestItem = {
      id: 'req-json-1',
      name: 'Create User',
      protocol: 'rest',
      method: 'POST',
      url: 'https://api.example.com/users',
      params: [],
      headers: [],
      bodyType: 'json',
      bodyContent: '{"email":"alice@example.com"}',
      body: { type: 'none' },
    };

    render(
      <RequestBuilderPane
        currentRequest={req}
        isLoading={false}
        activeEnvironment={null}
        onUpdateRequest={vi.fn()}
        onSend={vi.fn()}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onHoverVar={vi.fn()}
        projectCookies={[]}
        substituteVariables={(v) => v}
      />
    );

    const bodyTab = screen.getByRole('button', { name: /body/i });
    fireEvent.click(bodyTab);

    const rawRadio = screen.getByRole('radio', { name: 'raw' }) as HTMLInputElement;
    const noneRadio = screen.getByRole('radio', { name: 'none' }) as HTMLInputElement;
    expect(rawRadio.checked).toBe(true);
    expect(noneRadio.checked).toBe(false);

    const formatSelect = screen.getByRole('combobox') as HTMLSelectElement;
    expect(formatSelect.value).toBe('json');
  });
});
