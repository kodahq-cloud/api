import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestTabBar } from './RequestTabBar';
import { ApiRequestItem } from '../../types/request';

const makeReq = (id: string, name: string): ApiRequestItem => ({
  id,
  name,
  method: 'GET',
  url: `https://example.com/${id}`,
  headers: [],
  params: [],
  pathParams: [],
  auth: { type: 'none' },
  body: { type: 'none' },
});

describe('RequestTabBar drag and drop reordering', () => {
  it('reorders tabs when dragging a tab onto another tab', () => {
    const onReorderTabs = vi.fn();
    const requests = [makeReq('t1', 'First Tab'), makeReq('t2', 'Second Tab'), makeReq('t3', 'Third Tab')];

    render(
      <RequestTabBar
        openTabs={['t1', 't2', 't3']}
        activeRequestId="t1"
        requests={requests}
        draftRequests={{}}
        isRequestDirty={() => false}
        onSelectTab={vi.fn()}
        onCloseTab={vi.fn()}
        onCloseOtherTabs={vi.fn()}
        onCloseAllTabs={vi.fn()}
        onDuplicateTab={vi.fn()}
        onNewTab={vi.fn()}
        onReorderTabs={onReorderTabs}
      />
    );

    const firstTab = screen.getByTitle('First Tab');
    const thirdTab = screen.getByTitle('Third Tab');

    expect(firstTab.getAttribute('draggable')).toBe('true');

    const dataStore: Record<string, string> = {};
    const dataTransfer = {
      effectAllowed: '',
      dropEffect: '',
      setData: (type: string, val: string) => {
        dataStore[type] = val;
      },
      getData: (type: string) => dataStore[type] || '',
    };

    fireEvent.dragStart(firstTab, { dataTransfer });
    fireEvent.dragOver(thirdTab, { dataTransfer });
    fireEvent.drop(thirdTab, { dataTransfer });
    fireEvent.dragEnd(firstTab);

    expect(onReorderTabs).toHaveBeenCalledTimes(1);
    expect(onReorderTabs).toHaveBeenCalledWith(['t2', 't3', 't1']);
  });
});
