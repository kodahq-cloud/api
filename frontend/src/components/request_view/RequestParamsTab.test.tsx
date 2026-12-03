import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestParamsTab } from './RequestParamsTab';
import { KeyValuePair } from '../../types/request';

describe('RequestParamsTab', () => {
  it('always renders a trailing empty row for imported params and appends when filled', () => {
    const importedParams: KeyValuePair[] = [
      { id: '1', key: 'page', value: '1', enabled: true },
      { id: '2', key: 'limit', value: '10', enabled: true },
      { id: '3', key: 'search', value: '', enabled: true },
    ];
    const onChange = vi.fn();

    render(
      <RequestParamsTab
        params={importedParams}
        activeEnvironment={null}
        onChange={onChange}
        onHoverVar={vi.fn()}
      />
    );

    const keyInputs = screen.getAllByTestId('param-key-input') as HTMLInputElement[];
    expect(keyInputs).toHaveLength(4);
    expect(keyInputs[3].value).toBe('');

    fireEvent.change(keyInputs[3], { target: { value: 'sort' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0][0] as KeyValuePair[];
    expect(updated).toHaveLength(5);
    expect(updated[3].key).toBe('sort');
    expect(updated[4].key).toBe('');
  });
});
