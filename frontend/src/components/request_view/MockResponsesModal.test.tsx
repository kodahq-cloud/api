import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MockResponsesModal } from './MockResponsesModal';
import { MockServerModal } from './MockServerModal';
import { ApiRequestItem } from '../../types/request';

vi.mock('../../../bindings/github.com/kodahq-cloud/api/app', () => ({
  StartMockServer: vi.fn(),
  StopMockServer: vi.fn(),
  GetMockServerStatus: vi.fn().mockResolvedValue({ running: false, port: 9999 }),
}));

const baseReq: ApiRequestItem = {
  id: 'r-1',
  name: 'Login',
  method: 'POST',
  url: '{{url}}/login',
  params: [],
  headers: [],
};

const addPreset = (status: number, name: string) => {
  fireEvent.click(screen.getByTestId('mock-add-btn'));
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${status}\\s*${name}$`) }));
};

describe('MockResponsesModal', () => {
  it('adds responses, reorders priority and saves them', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<MockResponsesModal isOpen request={baseReq} onClose={onClose} onSave={onSave} />);

    expect(screen.getByText('/login')).toBeInTheDocument();
    expect(screen.getByTestId('mock-save-btn')).toBeDisabled();

    addPreset(200, 'Success');
    addPreset(400, 'Bad Request');

    let items = screen.getAllByTestId('mock-list-item');
    expect(items.map((i) => within(i).getByText(/^\d{3}$/).textContent)).toEqual(['200', '400']);

    // Move 400 above 200
    fireEvent.click(within(items[1]).getByLabelText('Higher priority'));
    items = screen.getAllByTestId('mock-list-item');
    expect(items.map((i) => within(i).getByText(/^\d{3}$/).textContent)).toEqual(['400', '200']);

    // Edit the selected (400) response
    fireEvent.change(screen.getByTestId('mock-name-input'), { target: { value: 'Wrong password' } });
    fireEvent.click(screen.getByTestId('mock-enabled-toggle'));

    fireEvent.click(screen.getByTestId('mock-save-btn'));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [requestId, mocks] = onSave.mock.calls[0];
    expect(requestId).toBe('r-1');
    expect(mocks.map((m: any) => [m.status, m.name, m.enabled])).toEqual([
      [400, 'Wrong password', false],
      [200, 'Success', true],
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the save error and stays open', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('disk full'));
    const onClose = vi.fn();
    render(<MockResponsesModal isOpen request={baseReq} onClose={onClose} onSave={onSave} />);
    addPreset(404, 'Not Found');
    fireEvent.click(screen.getByTestId('mock-save-btn'));
    expect(await screen.findByText('disk full')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('deletes responses', () => {
    render(
      <MockResponsesModal
        isOpen
        request={{ ...baseReq, mockResponses: [{ id: 'm1', name: 'OK', enabled: true, status: 200, headers: [], body: '', delayMs: 0 }] }}
        onClose={() => {}}
        onSave={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('mock-delete-btn'));
    expect(screen.queryAllByTestId('mock-list-item')).toHaveLength(0);
    expect(screen.getByTestId('mock-save-btn')).not.toBeDisabled();
  });

  it('disables editing in read-only workspaces', () => {
    render(<MockResponsesModal isOpen request={baseReq} readOnly onClose={() => {}} onSave={vi.fn()} />);
    expect(screen.getByTestId('mock-add-btn')).toBeDisabled();
  });

  it('adds and saves request match conditions', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<MockResponsesModal isOpen request={baseReq} onClose={() => {}} onSave={onSave} />);
    addPreset(200, 'Success');

    fireEvent.click(screen.getByTestId('mock-add-rule-btn'));
    fireEvent.click(screen.getByTestId('mock-add-rule-btn'));

    const rows = screen.getAllByTestId('mock-rule-row');
    expect(rows).toHaveLength(2);

    fireEvent.change(within(rows[0]).getByLabelText('Target'), { target: { value: 'body_json' } });
    fireEvent.change(within(rows[0]).getByLabelText('Key'), { target: { value: 'user.role' } });
    fireEvent.change(within(rows[0]).getByLabelText('Value'), { target: { value: 'admin' } });

    fireEvent.change(screen.getByTestId('mock-match-mode'), { target: { value: 'any' } });
    fireEvent.click(screen.getByTestId('mock-save-btn'));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [, mocks] = onSave.mock.calls[0];
    expect(mocks[0].matchMode).toBe('any');
    expect(mocks[0].matchRules).toHaveLength(2);
    expect(mocks[0].matchRules[0]).toMatchObject({
      enabled: true,
      target: 'body_json',
      key: 'user.role',
      operator: 'equals',
      value: 'admin',
    });
  });
});

describe('MockServerModal', () => {
  it('lists only requests with mocks, opens editor on click, and deletes mocks', () => {
    const onEditMock = vi.fn();
    const onDeleteMock = vi.fn();
    const mocked: ApiRequestItem = {
      ...baseReq,
      mockResponses: [
        { id: 'm1', name: 'OK', enabled: true, status: 200, headers: [], body: '', delayMs: 0 },
        { id: 'm2', name: 'Err', enabled: false, status: 500, headers: [], body: '', delayMs: 0 },
      ],
    };
    const plain: ApiRequestItem = { ...baseReq, id: 'r-2', name: 'Health', url: '{{url}}/health' };
    render(
      <MockServerModal
        isOpen
        activeProjectId="p-1"
        projectName="Demo"
        requests={[mocked, plain]}
        onClose={() => {}}
        onEditMock={onEditMock}
        onDeleteMock={onDeleteMock}
      />
    );
    const rows = screen.getAllByTestId('mocked-endpoint-row');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText('/login')).toBeInTheDocument();
    expect(within(rows[0]).getByText('500')).toBeInTheDocument();
    expect(screen.queryByText('Health')).not.toBeInTheDocument();

    fireEvent.click(within(rows[0]).getByTestId('mock-delete-endpoint-btn'));
    expect(onDeleteMock).toHaveBeenCalledWith(mocked);
    expect(onEditMock).not.toHaveBeenCalled();

    fireEvent.click(rows[0]);
    expect(onEditMock).toHaveBeenCalledWith(mocked);
  });

  it('explains how to add mocks when none are configured', () => {
    render(<MockServerModal isOpen activeProjectId="p-1" projectName="Demo" requests={[baseReq]} onClose={() => {}} />);
    expect(screen.getByText('No mock responses configured yet')).toBeInTheDocument();
  });
});
