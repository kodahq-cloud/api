import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CookieJarModal } from './CookieJarModal';
import type { CookieItem } from '../../types/request';

const sampleCookies: CookieItem[] = [
  {
    id: 'c-1',
    name: 'session',
    value: 'abc123',
    domain: 'api.example.com',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    createdAt: '2026-12-31T00:00:00Z',
  },
];

describe('CookieJarModal dialogs', () => {
  it('opens in-app confirmation dialog to clear all cookies without window.confirm', () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const onSaveCookies = vi.fn();

    render(
      <CookieJarModal
        isOpen
        onClose={vi.fn()}
        cookies={sampleCookies}
        onSaveCookies={onSaveCookies}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByText('Clear All Cookies')).toBeInTheDocument();
    expect(screen.getByText('Are you sure you want to clear all cookies in the jar?')).toBeInTheDocument();

    const clearButtons = screen.getAllByRole('button', { name: 'Clear All' });
    fireEvent.click(clearButtons[clearButtons.length - 1]);

    expect(onSaveCookies).toHaveBeenCalledWith([]);
    confirmSpy.mockRestore();
  });

  it('opens in-app Add Domain dialog without window.prompt', () => {
    const promptSpy = vi.spyOn(window, 'prompt');

    render(
      <CookieJarModal
        isOpen
        onClose={vi.fn()}
        cookies={sampleCookies}
        onSaveCookies={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('add-domain-btn'));
    expect(promptSpy).not.toHaveBeenCalled();

    const input = screen.getByPlaceholderText('e.g. api.example.com or localhost');
    fireEvent.change(input, { target: { value: 'Auth.Example.COM' } });
    fireEvent.submit(input.closest('form')!);

    expect(screen.getByText('Add Cookie to auth.example.com')).toBeInTheDocument();
    promptSpy.mockRestore();
  });
});
