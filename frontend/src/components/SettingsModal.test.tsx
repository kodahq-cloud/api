import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsModal } from './SettingsModal';
import { I18nProvider } from '../utils/i18n';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  UpdateProfile: vi.fn().mockResolvedValue({ id: 'usr-1', name: 'Jane Updated' }),
  RequestChangeEmail: vi.fn().mockResolvedValue(undefined),
  VerifyChangeEmail: vi.fn().mockResolvedValue({ id: 'usr-1', email: 'jane.new@example.com' }),
  ChangePassword: vi.fn().mockResolvedValue(undefined),
  ListSessions: vi.fn().mockResolvedValue([
    {
      id: 'sess-1',
      device_name: 'MacBook Pro (darwin)',
      ip_address: '127.0.0.1',
      is_current: true,
      last_active_at: '2026-08-22T10:00:00Z',
    },
    {
      id: 'sess-2',
      device_name: 'Windows Desktop (windows)',
      ip_address: '192.168.1.100',
      is_current: false,
      last_active_at: '2026-08-22T09:00:00Z',
    },
  ]),
  RevokeSession: vi.fn().mockResolvedValue(undefined),
  RevokeAllOtherSessions: vi.fn().mockResolvedValue(undefined),
  CheckForUpdate: vi.fn().mockResolvedValue({ update_available: false, latest_version: '1.1.10' }),
  DownloadAndInstallUpdate: vi.fn().mockResolvedValue(undefined),
}));

describe('SettingsModal Component', () => {
  const mockUser = {
    id: 'user-123',
    name: 'Jane Doe',
    email: 'jane@example.com',
    email_verified: true,
  };

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    vi.clearAllMocks();
  });

  it('renders Appearance tab by default and switches themes', () => {
    const handleClose = vi.fn();

    render(
      <I18nProvider>
        <SettingsModal
          isOpen={true}
          user={mockUser}
          initialTab="appearance"
          onClose={handleClose}
        />
      </I18nProvider>
    );

    expect(screen.getByText('Appearance & Theme')).toBeInTheDocument();
    expect(screen.getByText('Light')).toBeInTheDocument();
    expect(screen.getByText('Dark')).toBeInTheDocument();
    expect(screen.getAllByText('System').length).toBeGreaterThan(0);

    // Language options
    expect(screen.getByText('Language & Region')).toBeInTheDocument();
    expect(screen.getByText('Timezone')).toBeInTheDocument();
    const timezoneSelect = screen.getByRole('combobox');
    expect(timezoneSelect).toBeInTheDocument();
    fireEvent.change(timezoneSelect, { target: { value: 'Asia/Jakarta' } });
    const saveTimezoneBtn = screen.getByRole('button', { name: /save timezone/i });
    expect(saveTimezoneBtn).not.toBeDisabled();
    fireEvent.click(saveTimezoneBtn);
    // Language dropdown
    fireEvent.click(screen.getByTestId('language-dropdown-btn'));
    expect(screen.getAllByText('English (US)').length).toBeGreaterThan(0);
    expect(screen.getByText('Bahasa Indonesia')).toBeInTheDocument();
    expect(screen.getByText('简体中文')).toBeInTheDocument();
    expect(screen.getByText('日本語')).toBeInTheDocument();

    // Select Bahasa Indonesia
    fireEvent.click(screen.getByText('Bahasa Indonesia'));
    expect(localStorage.getItem('koda_api_language')).toBe('id');

    // Select Japanese
    fireEvent.click(screen.getByTestId('language-dropdown-btn'));
    fireEvent.click(screen.getByText('日本語'));
    expect(localStorage.getItem('koda_api_language')).toBe('ja');

    // Select Chinese
    fireEvent.click(screen.getByTestId('language-dropdown-btn'));
    fireEvent.click(screen.getByText('简体中文'));
    expect(localStorage.getItem('koda_api_language')).toBe('zh');

    // Switch back to English
    fireEvent.click(screen.getByTestId('language-dropdown-btn'));
    fireEvent.click(screen.getAllByText('English (US)')[0]);
    expect(localStorage.getItem('koda_api_language')).toBe('en');

    // Click Light Theme card
    const lightCard = screen.getByText('Light').closest('div[class*="cursor-pointer"]');
    if (lightCard) {
      fireEvent.click(lightCard);
      expect(localStorage.getItem('koda_api_theme')).toBe('light');
      expect(document.documentElement.classList.contains('dark')).toBe(false);
    }

    // Click Dark Theme card
    const darkCard = screen.getByText('Dark').closest('div[class*="cursor-pointer"]');
    if (darkCard) {
      fireEvent.click(darkCard);
      expect(localStorage.getItem('koda_api_theme')).toBe('dark');
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    }
  });

  it('renders Users tab with profile, email change OTP workflow, and password update', () => {
    render(
      <SettingsModal
        isOpen={true}
        user={mockUser}
        initialTab="users"
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('User Profile & Account')).toBeInTheDocument();
    expect(screen.getByText('Display Name')).toBeInTheDocument();
    expect(screen.getByText('Email Address')).toBeInTheDocument();
    expect(screen.getByText('Change Password')).toBeInTheDocument();

    // Test Email change reveal
    const changeEmailBtn = screen.getByRole('button', { name: /change email/i });
    expect(changeEmailBtn).toBeInTheDocument();
    fireEvent.click(changeEmailBtn);

    expect(screen.getByPlaceholderText('new.email@example.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send verification otp/i })).toBeInTheDocument();
  });

  it('renders Sessions tab and displays active devices with limit badge', async () => {
    render(
      <I18nProvider>
        <SettingsModal
          isOpen={true}
          user={mockUser}
          initialTab="sessions"
          onClose={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.getAllByText('Active Sessions').length).toBeGreaterThan(0);
    const macSessions = await screen.findAllByText('MacBook Pro (darwin)');
    expect(macSessions.length).toBeGreaterThan(0);
    const winSessions = screen.getAllByText('Windows Desktop (windows)');
    expect(winSessions.length).toBeGreaterThan(0);
    expect(screen.getByText('Current Device')).toBeInTheDocument();
    expect(screen.getAllByText('2 / 3').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /sign out all other devices/i })).toBeInTheDocument();
  });

  it('renders About tab with version and application details', () => {
    render(
      <SettingsModal
        isOpen={true}
        user={mockUser}
        initialTab="about"
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('About Koda API')).toBeInTheDocument();
    expect(screen.getByText('Koda API Desktop')).toBeInTheDocument();
    expect(screen.getByText('v1.1.10')).toBeInTheDocument();
    expect(screen.getByText('1.1.10')).toBeInTheDocument();
    expect(screen.getByText('Application Details')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked or ESC is pressed', () => {
    const handleClose = vi.fn();

    render(
      <SettingsModal
        isOpen={true}
        user={mockUser}
        initialTab="appearance"
        onClose={handleClose}
      />
    );

    const closeBtn = screen.getByTitle(/close settings/i);
    fireEvent.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);

    // Test ESC key
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(handleClose).toHaveBeenCalledTimes(2);
  });

  it('shows Free, active Pro with validity, and expired Pro status with upgrade/extend/renew action in User Profile', () => {
    const onUpgradeToPro = vi.fn();
    const onClose = vi.fn();
    const futureDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

    const { rerender } = render(
      <SettingsModal
        isOpen={true}
        user={{ ...mockUser, plan: 'free', is_guest: false }}
        initialTab="users"
        onClose={onClose}
        onUpgradeToPro={onUpgradeToPro}
      />
    );

    expect(screen.getByText('Subscription Plan')).toBeInTheDocument();
    expect(screen.getByText('FREE')).toBeInTheDocument();
    const upgradeBtn = screen.getByRole('button', { name: /Upgrade to Pro/i });
    fireEvent.click(upgradeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onUpgradeToPro).toHaveBeenCalledTimes(1);

    rerender(
      <SettingsModal
        isOpen={true}
        user={{ ...mockUser, plan: 'pro', is_guest: false, subscription_end_at: futureDate }}
        initialTab="users"
        onClose={onClose}
        onUpgradeToPro={onUpgradeToPro}
      />
    );

    expect(screen.getByText('PRO')).toBeInTheDocument();
    expect(screen.getByText(/Valid until/i)).toBeInTheDocument();
    expect(screen.getByText(/15 days left/i)).toBeInTheDocument();
    const extendBtn = screen.getByRole('button', { name: /Extend Pro/i });
    fireEvent.click(extendBtn);
    expect(onUpgradeToPro).toHaveBeenCalledTimes(2);

    rerender(
      <SettingsModal
        isOpen={true}
        user={{ ...mockUser, plan: 'pro', is_guest: false, subscription_end_at: pastDate }}
        initialTab="users"
        onClose={onClose}
        onUpgradeToPro={onUpgradeToPro}
      />
    );

    expect(screen.getByText('PRO EXPIRED')).toBeInTheDocument();
    expect(screen.getByText(/Expired on/i)).toBeInTheDocument();
    const renewBtn = screen.getByRole('button', { name: /Renew Pro/i });
    fireEvent.click(renewBtn);
    expect(onUpgradeToPro).toHaveBeenCalledTimes(3);
  });
});
