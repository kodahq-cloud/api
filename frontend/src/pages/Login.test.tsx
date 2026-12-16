import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Login } from './Login';

// Mock Wails bindings
vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  Login: vi.fn(),
  LoginGuest: vi.fn(),
  OAuthLogin: vi.fn(),
  VerifyOTP: vi.fn(),
  ResendOTP: vi.fn(),
}));

import {
  Login as mockApiLogin,
  LoginGuest as mockApiLoginGuest,
} from '../../bindings/github.com/kodahq-cloud/api/app';

describe('Login Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders login form properly', () => {
    render(
      <Login
        onSuccess={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    expect(screen.getByPlaceholderText(/developer@company\.com/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/••••••••/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /login/i })).toBeInTheDocument();
  });

  it('moves focus from email to password on Tab', async () => {
    const user = userEvent.setup();
    render(
      <Login
        onSuccess={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    const emailInput = screen.getByPlaceholderText(/developer@company\.com/i);
    const passInput = screen.getByPlaceholderText(/••••••••/i);

    emailInput.focus();
    expect(emailInput).toHaveFocus();

    await user.tab();
    expect(passInput).toHaveFocus();
  });

  it('validates empty inputs on submit', async () => {
    render(
      <Login
        onSuccess={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    const submitBtn = screen.getByRole('button', { name: /login/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(await screen.findByText(/please fill in all fields/i)).toBeInTheDocument();
    expect(mockApiLogin).not.toHaveBeenCalled();
  });

  it('calls Login API and triggers onSuccess when valid', async () => {
    const handleSuccess = vi.fn();
    (mockApiLogin as any).mockResolvedValue({
      user: { id: 'usr-1', email: 'test@example.com', name: 'Test User' },
    });

    render(
      <Login
        onSuccess={handleSuccess}
        onNavigateRegister={vi.fn()}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    const emailInput = screen.getByPlaceholderText(/developer@company\.com/i);
    const passInput = screen.getByPlaceholderText(/••••••••/i);

    fireEvent.change(emailInput, { target: { value: 'test@example.com' } });
    fireEvent.change(passInput, { target: { value: 'password123' } });

    const submitBtn = screen.getByRole('button', { name: /login/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockApiLogin).toHaveBeenCalledWith('test@example.com', 'password123');
      expect(handleSuccess).toHaveBeenCalledWith({
        id: 'usr-1',
        email: 'test@example.com',
        name: 'Test User',
      });
    });
  });

  it('displays error message when login fails', async () => {
    (mockApiLogin as any).mockRejectedValue({
      message: 'Invalid credentials.',
    });

    render(
      <Login
        onSuccess={vi.fn()}
        onNavigateRegister={vi.fn()}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    const emailInput = screen.getByPlaceholderText(/developer@company\.com/i);
    const passInput = screen.getByPlaceholderText(/••••••••/i);

    fireEvent.change(emailInput, { target: { value: 'wrong@example.com' } });
    fireEvent.change(passInput, { target: { value: 'wrongpass' } });

    const submitBtn = screen.getByRole('button', { name: /login/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/invalid credentials/i)).toBeInTheDocument();
  });

  it('renders Register button without bottom "Need an account?" link and triggers onNavigateRegister when clicked', () => {
    const handleNavigateRegister = vi.fn();

    render(
      <Login
        onSuccess={vi.fn()}
        onNavigateRegister={handleNavigateRegister}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    expect(screen.queryByText(/need an account\?/i)).not.toBeInTheDocument();
    const registerBtns = screen.getAllByRole('button', { name: /register/i });
    expect(registerBtns).toHaveLength(1);

    fireEvent.click(registerBtns[0]);
    expect(handleNavigateRegister).toHaveBeenCalledTimes(1);
  });

  it('calls LoginGuest API and triggers onSuccess when guest button is clicked', async () => {
    const handleSuccess = vi.fn();
    (mockApiLoginGuest as any).mockResolvedValue({
      user: { id: 'guest-1', is_guest: true, name: 'Guest' },
    });

    render(
      <Login
        onSuccess={handleSuccess}
        onNavigateRegister={vi.fn()}
        onNavigateForgotPassword={vi.fn()}
      />
    );

    const guestBtn = screen.getByTestId('login-guest-btn');
    expect(guestBtn).toBeInTheDocument();
    fireEvent.click(guestBtn);

    await waitFor(() => {
      expect(mockApiLoginGuest).toHaveBeenCalledTimes(1);
      expect(handleSuccess).toHaveBeenCalledWith({
        id: 'guest-1',
        is_guest: true,
        name: 'Guest',
      });
    });
  });
});
