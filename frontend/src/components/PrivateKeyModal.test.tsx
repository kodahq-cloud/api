import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PrivateKeyModal } from './PrivateKeyModal';

// Mock Wails bindings
vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  SavePrivateKeyFile: vi.fn(),
}));

import { SavePrivateKeyFile as mockSavePrivateKeyFile } from '../../bindings/github.com/kodahq-cloud/api/app';

describe('PrivateKeyModal Component', () => {
  const mockPrivateKey = '-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----';
  const mockEmail = 'user@example.com';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders correctly when open', () => {
    render(
      <PrivateKeyModal
        isOpen={true}
        email={mockEmail}
        privateKey={mockPrivateKey}
        onContinue={vi.fn()}
      />
    );

    expect(screen.getByText(/save your rsa private key/i)).toBeInTheDocument();
    expect(screen.getByText(mockEmail)).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue(mockPrivateKey);
  });

  it('handles native private key file save', async () => {
    (mockSavePrivateKeyFile as any).mockResolvedValue('/Users/tss/Downloads/koda_api_key.txt');

    render(
      <PrivateKeyModal
        isOpen={true}
        email={mockEmail}
        privateKey={mockPrivateKey}
        onContinue={vi.fn()}
      />
    );

    const downloadBtn = screen.getByRole('button', { name: /download \/ save koda_api_key\.txt/i });
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(mockSavePrivateKeyFile).toHaveBeenCalledWith('koda_api_key.txt', mockPrivateKey);
    });

    expect(await screen.findByText(/koda_api_key\.txt Saved \/ Downloaded/i)).toBeInTheDocument();
    expect(screen.getByText(/saved to: \/Users\/tss\/Downloads\/koda_api_key\.txt/i)).toBeInTheDocument();
  });

  it('allows user to acknowledge and continue', async () => {
    const onContinue = vi.fn();
    render(
      <PrivateKeyModal
        isOpen={true}
        email={mockEmail}
        privateKey={mockPrivateKey}
        onContinue={onContinue}
      />
    );

    const continueBtn = screen.getByRole('button', { name: /continue to email verification/i });
    expect(continueBtn).toBeDisabled();

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    expect(continueBtn).not.toBeDisabled();
    fireEvent.click(continueBtn);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
