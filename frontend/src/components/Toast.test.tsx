import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ToastProvider, useToast } from './Toast';

const TestComponent: React.FC = () => {
  const toast = useToast();
  return (
    <div>
      <button onClick={() => toast.success('Operation succeeded!')}>Trigger Success</button>
      <button onClick={() => toast.error('Something failed!')}>Trigger Error</button>
      <button onClick={() => toast.info('Notice here')}>Trigger Info</button>
    </div>
  );
};

describe('Toast Component', () => {
  it('renders and displays toast messages when triggered', () => {
    render(
      <ToastProvider>
        <TestComponent />
      </ToastProvider>
    );

    const successBtn = screen.getByText('Trigger Success');
    fireEvent.click(successBtn);

    expect(screen.getByText('Operation succeeded!')).toBeInTheDocument();
    expect(screen.getByTestId('toast-success')).toBeInTheDocument();
  });

  it('allows dismissing a toast manually', () => {
    render(
      <ToastProvider>
        <TestComponent />
      </ToastProvider>
    );

    const errorBtn = screen.getByText('Trigger Error');
    fireEvent.click(errorBtn);

    expect(screen.getByText('Something failed!')).toBeInTheDocument();

    const dismissBtn = screen.getByTitle('Dismiss');
    fireEvent.click(dismissBtn);

    expect(screen.queryByText('Something failed!')).not.toBeInTheDocument();
  });
});
