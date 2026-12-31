import React, { useCallback, useEffect, useState } from 'react';
import { MaterialIcon } from './icons/MaterialIcon';
import {
  ListLinkedIdentities,
  LinkOAuthIdentity,
  UnlinkOAuthIdentity,
  ViewRecoveryCode,
  ViewRecoveryCodeViaOAuth,
  RotateRecoveryCode,
  SetPassword,
  SavePrivateKeyFile,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { getErrorMessage } from '../utils/error';
import { RecoveryCodeModal } from './RecoveryCodeModal';
import { GoogleLogo, GitHubLogo } from './icons/OAuthIcons';

interface AccountSecurityPanelProps {
  user?: domain.User | null;
  onUserUpdated?: (user: domain.User) => void;
}

export const AccountSecurityPanel: React.FC<AccountSecurityPanelProps> = ({ user, onUserUpdated }) => {
  const [identities, setIdentities] = useState<domain.OAuthIdentity[]>([]);
  const [hasPassword, setHasPassword] = useState<boolean>(Boolean(user?.has_password));
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [linkBusy, setLinkBusy] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Set password state (for OAuth-only accounts)
  const [showSetPassword, setShowSetPassword] = useState(false);
  const [newPwd, setNewPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);

  // View recovery code state
  const [showVerifyPrompt, setShowVerifyPrompt] = useState(false);
  const [verifyPwd, setVerifyPwd] = useState('');
  const [revealedCode, setRevealedCode] = useState<string | null>(null);
  const [rotatedCode, setRotatedCode] = useState<string | null>(null);
  const [rcBusy, setRcBusy] = useState(false);
  const [rcError, setRcError] = useState<string | null>(null);
  const [rcCopied, setRcCopied] = useState(false);
  const [rcDownloading, setRcDownloading] = useState(false);
  const [rcDownloaded, setRcDownloaded] = useState(false);

  const handleCopyRevealedCode = () => {
    if (!revealedCode) return;
    navigator.clipboard.writeText(revealedCode).catch(() => {});
    setRcCopied(true);
    setTimeout(() => setRcCopied(false), 2000);
  };

  const handleDownloadRevealedCode = async () => {
    if (!revealedCode || rcDownloading) return;
    setRcError(null);
    setRcDownloading(true);
    const content = `Koda API Recovery Code\nAccount: ${user?.email || ''}\nRecovery Code: ${revealedCode}\n\nKeep this code in a safe place. It is required to unlock your encrypted workspaces on a new device.\n`;
    try {
      if (typeof SavePrivateKeyFile === 'function') {
        const savedLocation = await SavePrivateKeyFile('koda_recovery_code.txt', content);
        if (savedLocation) {
          setRcDownloaded(true);
          setTimeout(() => setRcDownloaded(false), 2000);
        }
      } else {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'koda_recovery_code.txt';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        setRcDownloaded(true);
        setTimeout(() => setRcDownloaded(false), 2000);
      }
    } catch (err: any) {
      setRcError(err?.message || 'Failed to save recovery code file');
    } finally {
      setRcDownloading(false);
    }
  };

  const loadIdentities = useCallback(async () => {
    if (typeof ListLinkedIdentities !== 'function') return;
    setLoadingLinks(true);
    try {
      const res = await ListLinkedIdentities();
      setIdentities(res?.identities || []);
      setHasPassword(Boolean(res?.has_password));
    } catch {
      // Ignore if offline
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  useEffect(() => {
    if (user && !user.is_guest) {
      loadIdentities();
    }
  }, [user, loadIdentities]);

  if (!user || user.is_guest) return null;

  const googleIdentity = identities.find((i) => i.provider === 'google');
  const githubIdentity = identities.find((i) => i.provider === 'github');

  const handleLink = async (provider: 'google' | 'github') => {
    setLinkBusy(provider);
    setLinkError(null);
    try {
      await LinkOAuthIdentity(provider);
      await loadIdentities();
    } catch (err: any) {
      setLinkError(getErrorMessage(err, `Failed to connect ${provider}.`));
    } finally {
      setLinkBusy(null);
    }
  };

  const handleUnlink = async (provider: 'google' | 'github') => {
    setLinkBusy(provider);
    setLinkError(null);
    try {
      await UnlinkOAuthIdentity(provider);
      await loadIdentities();
    } catch (err: any) {
      setLinkError(getErrorMessage(err, `Failed to disconnect ${provider}.`));
    } finally {
      setLinkBusy(null);
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd.length < 6) {
      setLinkError('Password must be at least 6 characters.');
      return;
    }
    setPwdBusy(true);
    setLinkError(null);
    try {
      await SetPassword(newPwd);
      setHasPassword(true);
      setShowSetPassword(false);
      setNewPwd('');
      setPwdMsg('Password set successfully. You can now also sign in with email & password.');
      if (onUserUpdated && user) {
        onUserUpdated({ ...user, has_password: true });
      }
    } catch (err: any) {
      setLinkError(getErrorMessage(err, 'Failed to set password.'));
    } finally {
      setPwdBusy(false);
    }
  };

  const handleViewWithPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRcBusy(true);
    setRcError(null);
    try {
      const code = await ViewRecoveryCode(verifyPwd);
      setRevealedCode(code);
      setShowVerifyPrompt(false);
      setVerifyPwd('');
    } catch (err: any) {
      setRcError(getErrorMessage(err, 'Incorrect password or recovery code unavailable.'));
    } finally {
      setRcBusy(false);
    }
  };

  const handleViewWithOAuth = async (provider: 'google' | 'github') => {
    setRcBusy(true);
    setRcError(null);
    try {
      const code = await ViewRecoveryCodeViaOAuth(provider);
      setRevealedCode(code);
      setShowVerifyPrompt(false);
    } catch (err: any) {
      setRcError(getErrorMessage(err, 'OAuth verification failed.'));
    } finally {
      setRcBusy(false);
    }
  };

  const handleRotateCode = async () => {
    setRcBusy(true);
    setRcError(null);
    try {
      const code = await RotateRecoveryCode();
      setRotatedCode(code);
      setRevealedCode(null);
    } catch (err: any) {
      setRcError(getErrorMessage(err, 'Failed to rotate recovery code.'));
    } finally {
      setRcBusy(false);
    }
  };

  return (
    <>
      {/* Connected Login Methods */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Connected Login Methods</h3>
            <p className="text-label text-on-surface-variant mt-0.5">
              Sign in to this account using any connected method.
            </p>
          </div>
          {loadingLinks && (
            <MaterialIcon name="progress_activity" className="animate-spin text-base text-on-surface-variant" />
          )}
        </div>

        {linkError && (
          <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-error text-xs">{linkError}</div>
        )}
        {pwdMsg && (
          <div className="p-2.5 rounded-lg bg-success/10 border border-success/20 text-success text-xs">{pwdMsg}</div>
        )}

        <div className="space-y-2.5">
          {/* Password row */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-surface-container-lowest border border-outline-variant">
            <div>
              <div className="text-xs font-semibold text-on-surface">Email &amp; Password</div>
              <div className="text-label text-on-surface-variant">
                {hasPassword ? 'Password login is active' : 'No password set (OAuth-only)'}
              </div>
            </div>
            {!hasPassword ? (
              <button
                type="button"
                onClick={() => setShowSetPassword(!showSetPassword)}
                className="px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 cursor-pointer"
              >
                Set Password
              </button>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-success/10 text-success text-2xs font-semibold">
                Connected
              </span>
            )}
          </div>

          {showSetPassword && !hasPassword && (
            <form onSubmit={handleSetPassword} className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant flex gap-2">
              <input
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="New password (min 6 chars)"
                className="flex-1 px-3 py-1.5 rounded-lg bg-surface border border-outline-variant text-xs text-on-surface"
              />
              <button
                type="submit"
                disabled={pwdBusy}
                className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
              >
                {pwdBusy ? 'Saving...' : 'Save'}
              </button>
            </form>
          )}

          {/* Google row */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-surface-container-lowest border border-outline-variant">
            <div className="flex items-center gap-3">
              <div className="size-8 rounded-lg bg-surface-container flex items-center justify-center border border-outline-variant/60 shrink-0">
                <GoogleLogo className="size-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-on-surface">Google</div>
                <div className="text-label text-on-surface-variant">
                  {googleIdentity ? googleIdentity.provider_email || 'Connected' : 'Not connected'}
                </div>
              </div>
            </div>
            {googleIdentity ? (
              <button
                type="button"
                disabled={linkBusy !== null}
                onClick={() => handleUnlink('google')}
                className="px-3 py-1.5 rounded-lg border border-outline-variant text-xs text-on-surface-variant hover:text-error cursor-pointer"
              >
                {linkBusy === 'google' ? '...' : 'Disconnect'}
              </button>
            ) : (
              <button
                type="button"
                disabled={linkBusy !== null}
                onClick={() => handleLink('google')}
                className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
              >
                {linkBusy === 'google' ? 'Connecting...' : 'Connect Google'}
              </button>
            )}
          </div>

          {/* GitHub row */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-surface-container-lowest border border-outline-variant">
            <div className="flex items-center gap-3">
              <div className="size-8 rounded-lg bg-surface-container flex items-center justify-center border border-outline-variant/60 shrink-0 text-on-surface">
                <GitHubLogo className="size-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-on-surface">GitHub</div>
                <div className="text-label text-on-surface-variant">
                  {githubIdentity
                    ? githubIdentity.provider_username || githubIdentity.provider_email || 'Connected'
                    : 'Not connected'}
                </div>
              </div>
            </div>
            {githubIdentity ? (
              <button
                type="button"
                disabled={linkBusy !== null}
                onClick={() => handleUnlink('github')}
                className="px-3 py-1.5 rounded-lg border border-outline-variant text-xs text-on-surface-variant hover:text-error cursor-pointer"
              >
                {linkBusy === 'github' ? '...' : 'Disconnect'}
              </button>
            ) : (
              <button
                type="button"
                disabled={linkBusy !== null}
                onClick={() => handleLink('github')}
                className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
              >
                {linkBusy === 'github' ? 'Connecting...' : 'Connect GitHub'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recovery Code Management */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
        <div>
          <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Recovery Code (E2EE Key)</h3>
          <p className="text-label text-on-surface-variant mt-0.5">
            Required to unlock encrypted workspaces on new devices. Identity verification is required before viewing.
          </p>
        </div>

        {rcError && (
          <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-error text-xs">{rcError}</div>
        )}

        {revealedCode && (
          <div className="p-3 rounded-xl bg-surface-container-lowest border border-primary/40 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-label font-semibold text-primary">Your Recovery Code</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyRevealedCode}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-outline-variant bg-surface hover:bg-surface-container-high text-on-surface text-label font-medium transition-colors cursor-pointer"
                >
                  <MaterialIcon name={rcCopied ? 'check' : 'content_copy'} className="text-xs" />
                  <span>{rcCopied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  disabled={rcDownloading}
                  onClick={() => void handleDownloadRevealedCode()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-outline-variant bg-surface hover:bg-surface-container-high text-on-surface text-label font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  <MaterialIcon name={rcDownloading ? 'progress_activity' : rcDownloaded ? 'check_circle' : 'download'} className={`text-xs ${rcDownloading ? 'animate-spin' : ''}`} />
                  <span>{rcDownloaded ? 'Saved' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRevealedCode(null)}
                  className="px-1.5 py-1 text-label text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  Hide
                </button>
              </div>
            </div>
            <div className="font-mono text-xs text-on-surface select-all break-all">{revealedCode}</div>
          </div>
        )}

        {showVerifyPrompt && (
          <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant space-y-3">
            {hasPassword ? (
              <form onSubmit={handleViewWithPassword} className="space-y-2.5">
                <label className="block text-label font-medium text-on-surface-variant">
                  Enter your account password to reveal Recovery Code
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    required
                    value={verifyPwd}
                    onChange={(e) => setVerifyPwd(e.target.value)}
                    placeholder="Account password"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-surface border border-outline-variant text-xs text-on-surface"
                  />
                  <button
                    type="submit"
                    disabled={rcBusy}
                    className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
                  >
                    {rcBusy ? 'Verifying...' : 'Verify'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVerifyPrompt(false)}
                    className="px-2.5 py-1.5 rounded-lg border border-outline-variant text-xs text-on-surface-variant cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-2">
                <p className="text-label text-on-surface-variant">
                  Verify your identity via a connected OAuth provider to reveal your Recovery Code:
                </p>
                <div className="flex gap-2">
                  {googleIdentity && (
                    <button
                      type="button"
                      disabled={rcBusy}
                      onClick={() => handleViewWithOAuth('google')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
                    >
                      <GoogleLogo className="size-3.5" />
                      <span>Verify with Google</span>
                    </button>
                  )}
                  {githubIdentity && (
                    <button
                      type="button"
                      disabled={rcBusy}
                      onClick={() => handleViewWithOAuth('github')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer"
                    >
                      <GitHubLogo className="size-3.5" />
                      <span>Verify with GitHub</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowVerifyPrompt(false)}
                    className="px-2.5 py-1.5 rounded-lg border border-outline-variant text-xs text-on-surface-variant cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={rcBusy}
            onClick={() => {
              setRcError(null);
              setShowVerifyPrompt(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant hover:border-primary/50 text-xs font-medium text-on-surface cursor-pointer"
          >
            View Recovery Code
          </button>
          <button
            type="button"
            disabled={rcBusy}
            onClick={handleRotateCode}
            className="px-3.5 py-2 rounded-xl bg-primary/10 border border-primary/30 hover:bg-primary/20 text-xs font-medium text-primary cursor-pointer"
          >
            {rcBusy ? 'Generating...' : 'Rotate Recovery Code'}
          </button>
        </div>
      </div>

      {rotatedCode && (
        <RecoveryCodeModal
          isOpen={true}
          email={user.email}
          recoveryCode={rotatedCode}
          continueLabel="Done"
          onContinue={() => setRotatedCode(null)}
        />
      )}
    </>
  );
};
