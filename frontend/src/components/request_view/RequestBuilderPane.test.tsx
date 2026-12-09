import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestBuilderPane } from './RequestBuilderPane';
import { ApiRequestItem } from '../../types/request';

const baseRequest: ApiRequestItem = {
  id: 'req-1',
  name: 'My Request',
  project_id: 'proj-1',
  method: 'GET',
  url: '',
  headers: [],
  params: [],
  pathParams: [],
  auth: { type: 'none' },
  body: { type: 'none' },
};

describe('RequestBuilderPane URL cURL paste', () => {
  it('parses pasted cURL command directly into request updates', () => {
    const onUpdateRequest = vi.fn();
    render(
      <RequestBuilderPane
        currentRequest={baseRequest}
        activeEnvironment={null}
        projectCookies={[]}
        isLoading={false}
        onUpdateRequest={onUpdateRequest}
        onSend={vi.fn()}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onHoverVar={vi.fn()}
        substituteVariables={(s) => s}
      />
    );

    const urlInput = screen.getByTestId('url-input');
    const curl = `curl -X POST "https://rnd-api.staging.nabatisnack.co.id/v1/manufacture-spec/168/plant" \\\n  -H "Content-Type: application/json" \\\n  -d '{"plant_code":["K118"]}'`;

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as any;
    pasteEvent.clipboardData = {
      getData: (type: string) => (type === 'text/plain' ? curl : ''),
    };

    fireEvent(urlInput, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(onUpdateRequest).toHaveBeenCalledTimes(1);
    const updates = onUpdateRequest.mock.calls[0][0];
    expect(updates.method).toBe('POST');
    expect(updates.url).toBe('https://rnd-api.staging.nabatisnack.co.id/v1/manufacture-spec/168/plant');
    expect(updates.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'Content-Type', value: 'application/json', enabled: true }),
      ])
    );
    expect(updates.bodyType).toBe('json');
    expect(updates.bodyContent).toBe('{"plant_code":["K118"]}');
  });

  it('does not intercept normal URL paste', () => {
    const onUpdateRequest = vi.fn();
    render(
      <RequestBuilderPane
        currentRequest={baseRequest}
        activeEnvironment={null}
        projectCookies={[]}
        isLoading={false}
        onUpdateRequest={onUpdateRequest}
        onSend={vi.fn()}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onHoverVar={vi.fn()}
        substituteVariables={(s) => s}
      />
    );

    const urlInput = screen.getByTestId('url-input');
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as any;
    pasteEvent.clipboardData = {
      getData: (type: string) => (type === 'text/plain' ? 'https://api.example.com/users' : ''),
    };

    fireEvent(urlInput, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(false);
    expect(onUpdateRequest).not.toHaveBeenCalled();
  });
});
