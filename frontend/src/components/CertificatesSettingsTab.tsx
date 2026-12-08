import React, { useState, useEffect } from 'react';
import {
  TlsSettings,
  loadTlsSettings,
  saveTlsSettings,
} from '../utils/tlsSettings';
import {
  ListClientCertificates,
  SaveClientCertificate,
  ToggleClientCertificate,
  DeleteClientCertificate,
} from '../../bindings/github.com/kodahq-cloud/api/app';

interface CertView {
  id: string;
  name: string;
  host: string;
  port?: string;
  has_key: boolean;
  has_passphrase: boolean;
  enabled: boolean;
}

export const CertificatesSettingsTab: React.FC = () => {
  const [settings, setSettings] = useState<TlsSettings>(() => loadTlsSettings());
  const [certs, setCerts] = useState<CertView[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  const [newHost, setNewHost] = useState('');
  const [newPort, setNewPort] = useState('');
  const [newName, setNewName] = useState('');
  const [newCertPem, setNewCertPem] = useState('');
  const [newKeyPem, setNewKeyPem] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const refreshCerts = async () => {
    if (typeof ListClientCertificates !== 'function') return;
    try {
      const list = await ListClientCertificates();
      setCerts((list || []).filter(Boolean) as CertView[]);
    } catch {
      // ignore in browser preview
    }
  };

  useEffect(() => {
    refreshCerts();
    // Migrate any legacy plaintext certs out of localStorage
    if (settings.clientCertificates.length > 0) {
      saveTlsSettings({ ...settings, clientCertificates: [] });
    }
  }, []);

  const updateSettings = (next: TlsSettings) => {
    const sanitized = { ...next, clientCertificates: [] };
    setSettings(sanitized);
    saveTlsSettings(sanitized);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setter(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleAddCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHost.trim() || !newCertPem.trim() || !newKeyPem.trim()) return;
    if (typeof SaveClientCertificate === 'function') {
      await SaveClientCertificate({
        name: newName.trim() || newHost.trim(),
        host: newHost.trim(),
        port: newPort.trim(),
        cert_pem: newCertPem.trim(),
        key_pem: newKeyPem.trim(),
        passphrase: newPassphrase,
        enabled: true,
      });
      await refreshCerts();
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    }
    setNewHost('');
    setNewPort('');
    setNewName('');
    setNewCertPem('');
    setNewKeyPem('');
    setNewPassphrase('');
    setShowAddForm(false);
  };

  const toggleCert = async (id: string) => {
    if (typeof ToggleClientCertificate === 'function') {
      await ToggleClientCertificate(id);
      await refreshCerts();
    }
  };

  const deleteCert = async (id: string) => {
    if (typeof DeleteClientCertificate === 'function') {
      await DeleteClientCertificate(id);
      await refreshCerts();
    }
  };

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-on-surface">
            SSL / TLS & Client Certificates (mTLS)
          </h3>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Configure certificate verification, custom CA trust stores, and encrypted per-host mTLS client certificates.
          </p>
        </div>
        {savedNotice && (
          <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            Saved
          </span>
        )}
      </div>

      {/* Global SSL Verification Toggle */}
      <div className="p-4 rounded-xl bg-surface-container border border-outline-variant/40 flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-medium text-on-surface">
            Verify SSL Certificates
          </div>
          <div className="text-xs text-on-surface-variant mt-0.5">
            Enforce strict TLS certificate chain & hostname verification for HTTPS requests (recommended).
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.verifySSL}
          onClick={() => updateSettings({ ...settings, verifySSL: !settings.verifySSL })}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
            settings.verifySSL ? 'bg-primary' : 'bg-surface-container-highest'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              settings.verifySSL ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Custom CA Certificate */}
      <div className="p-4 rounded-xl bg-surface-container border border-outline-variant/40 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-on-surface">Custom CA Certificate (PEM)</div>
            <div className="text-xs text-on-surface-variant">
              Append a custom root or intermediate CA certificate to trust internal/self-signed endpoints.
            </div>
          </div>
          <label className="px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-container-high hover:bg-surface-container-highest text-on-surface cursor-pointer border border-outline-variant/40">
            Upload .pem/.crt
            <input
              type="file"
              accept=".pem,.crt,.cer"
              className="hidden"
              onChange={(e) =>
                handleFileUpload(e, (val) => updateSettings({ ...settings, caCertPem: val }))
              }
            />
          </label>
        </div>
        <textarea
          value={settings.caCertPem}
          onChange={(e) => updateSettings({ ...settings, caCertPem: e.target.value })}
          placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
          rows={4}
          className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-2.5 text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
        />
      </div>

      {/* mTLS Client Certificates */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-on-surface">mTLS Client Certificates (Encrypted at Rest)</div>
            <div className="text-xs text-on-surface-variant">
              Automatically attach client certificate & private key when requesting matching hosts (supports wildcards like <code className="text-primary">*.internal.local</code>).
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-on-primary hover:bg-primary/90 cursor-pointer"
          >
            {showAddForm ? 'Cancel' : '+ Add Certificate'}
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddCert}
            className="p-4 rounded-xl bg-surface-container border border-primary/30 space-y-3"
          >
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                  Label (optional)
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Production mTLS"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 px-2.5 py-1.5 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                  Host Pattern *
                </label>
                <input
                  type="text"
                  required
                  value={newHost}
                  onChange={(e) => setNewHost(e.target.value)}
                  placeholder="api.example.com or *.example.com"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 px-2.5 py-1.5 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                  Port (optional)
                </label>
                <input
                  type="text"
                  value={newPort}
                  onChange={(e) => setNewPort(e.target.value)}
                  placeholder="443"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 px-2.5 py-1.5 text-xs text-on-surface"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-on-surface-variant">
                    Client Certificate (PEM) *
                  </label>
                  <label className="text-[10px] text-primary cursor-pointer hover:underline">
                    Load file
                    <input
                      type="file"
                      accept=".pem,.crt,.cer"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, setNewCertPem)}
                    />
                  </label>
                </div>
                <textarea
                  required
                  rows={4}
                  value={newCertPem}
                  onChange={(e) => setNewCertPem(e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-2 text-[11px] font-mono text-on-surface"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-on-surface-variant">
                    Private Key (PEM) *
                  </label>
                  <label className="text-[10px] text-primary cursor-pointer hover:underline">
                    Load file
                    <input
                      type="file"
                      accept=".pem,.key"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, setNewKeyPem)}
                    />
                  </label>
                </div>
                <textarea
                  required
                  rows={4}
                  value={newKeyPem}
                  onChange={(e) => setNewKeyPem(e.target.value)}
                  placeholder="-----BEGIN PRIVATE KEY-----"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-2 text-[11px] font-mono text-on-surface"
                />
              </div>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="flex-1 max-w-xs">
                <label className="block text-[11px] font-medium text-on-surface-variant mb-1">
                  Key Passphrase (optional)
                </label>
                <input
                  type="password"
                  value={newPassphrase}
                  onChange={(e) => setNewPassphrase(e.target.value)}
                  placeholder="Passphrase if key is encrypted"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant/40 px-2.5 py-1.5 text-xs text-on-surface"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary/90 cursor-pointer"
              >
                Save Client Certificate
              </button>
            </div>
          </form>
        )}

        {certs.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-outline-variant/40 text-xs text-on-surface-variant">
            No mTLS client certificates configured yet.
          </div>
        ) : (
          <div className="space-y-2">
            {certs.map((cert) => (
              <div
                key={cert.id}
                className="p-3 rounded-xl bg-surface-container border border-outline-variant/40 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-on-surface truncate">
                      {cert.name || cert.host}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant">
                      {cert.host}
                      {cert.port ? `:${cert.port}` : ''}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400">
                      Encrypted
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleCert(cert.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      cert.enabled
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-surface-container-high text-on-surface-variant'
                    }`}
                  >
                    {cert.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteCert(cert.id)}
                    className="px-2 py-1 rounded text-[11px] font-medium text-red-400 hover:bg-red-500/10 cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
