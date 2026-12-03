import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Register } from './Register';

// Mock Wails bindings
vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  Register: vi.fn(),
  Login: vi.fn(),
  GetLocalKeyPair: vi.fn(),
  VerifyOTP: vi.fn(),
  ResendOTP: vi.fn(),
}));

import {
  Register as mockApiRegister,
  GetLocalKeyPair as mockApiGetLocalKeyPair,
} from '../../bindings/github.com/kodahq-cloud/api/app';

describe('Register Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders registration form properly', () => {
    render(<Register onSuccess={vi.fn()} onNavigateLogin={vi.fn()} />);

    expect(screen.getByPlaceholderText(/john doe/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/developer@example\.com/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/••••••••/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^register$/i })).toBeInTheDocument();
  });

  it('validates short password', async () => {
    render(<Register onSuccess={vi.fn()} onNavigateLogin={vi.fn()} />);

    const nameInput = screen.getByPlaceholderText(/john doe/i);
    const emailInput = screen.getByPlaceholderText(/developer@example\.com/i);
    const passInput = screen.getByPlaceholderText(/••••••••/i);

    fireEvent.change(nameInput, { target: { value: 'John' } });
    fireEvent.change(emailInput, { target: { value: 'john@example.com' } });
    fireEvent.change(passInput, { target: { value: '123' } });

    const submitBtn = screen.getByRole('button', { name: /^register$/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/password must be at least 6 characters/i)).toBeInTheDocument();
    expect(mockApiRegister).not.toHaveBeenCalled();
  });

  it('registers user and shows private key modal when keys are returned', async () => {
    (mockApiRegister as any).mockResolvedValue({
      user: { id: 'usr-new', email: 'alice@example.com', name: 'Alice' },
    });
    (mockApiGetLocalKeyPair as any).mockResolvedValue({
      public_key: 'mock-pub',
      private_key: '-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----',
    });

    render(<Register onSuccess={vi.fn()} onNavigateLogin={vi.fn()} />);

    const nameInput = screen.getByPlaceholderText(/john doe/i);
    const emailInput = screen.getByPlaceholderText(/developer@example\.com/i);
    const passInput = screen.getByPlaceholderText(/••••••••/i);

    fireEvent.change(nameInput, { target: { value: 'Alice' } });
    fireEvent.change(emailInput, { target: { value: 'alice@example.com' } });
    fireEvent.change(passInput, { target: { value: 'securePass123!' } });

    const submitBtn = screen.getByRole('button', { name: /^register$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockApiRegister).toHaveBeenCalledWith('Alice', 'alice@example.com', 'securePass123!');
      expect(mockApiGetLocalKeyPair).toHaveBeenCalledWith('alice@example.com');
    });

    expect(await screen.findByText(/save your rsa private key/i)).toBeInTheDocument();
  });
});
