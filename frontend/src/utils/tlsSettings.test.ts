import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadTlsSettings,
  saveTlsSettings,
  matchClientCertificate,
  resolveTlsPayloadForUrl,
  ClientCertificateEntry,
} from './tlsSettings';

describe('tlsSettings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('matches exact host, wildcard host, and port', () => {
    const certs: ClientCertificateEntry[] = [
      {
        id: '1',
        host: 'api.internal.local',
        port: '8443',
        certPem: 'CERT-1',
        keyPem: 'KEY-1',
        enabled: true,
      },
      {
        id: '2',
        host: '*.prod.example.com',
        certPem: 'CERT-2',
        keyPem: 'KEY-2',
        enabled: true,
      },
      {
        id: '3',
        host: 'disabled.example.com',
        certPem: 'CERT-3',
        keyPem: 'KEY-3',
        enabled: false,
      },
    ];

    expect(matchClientCertificate('https://api.internal.local:8443/v1/users', certs)?.id).toBe('1');
    expect(matchClientCertificate('https://api.internal.local:9000/v1/users', certs)).toBeUndefined();
    expect(matchClientCertificate('https://payments.prod.example.com/charge', certs)?.id).toBe('2');
    expect(matchClientCertificate('https://disabled.example.com/health', certs)).toBeUndefined();
  });

  it('resolves verify_ssl, ca_cert_pem, and matched mTLS client cert', () => {
    saveTlsSettings({
      verifySSL: true,
      caCertPem: '-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----',
      clientCertificates: [
        {
          id: 'c1',
          host: 'secure.local',
          certPem: 'CLIENT-CERT',
          keyPem: 'CLIENT-KEY',
          passphrase: 'secret',
          enabled: true,
        },
      ],
    });

    const loaded = loadTlsSettings();
    expect(loaded.verifySSL).toBe(true);

    const payload = resolveTlsPayloadForUrl('https://secure.local/api');
    expect(payload.verify_ssl).toBe(true);
    expect(payload.ca_cert_pem).toContain('CA');
    expect(payload.client_cert_pem).toBe('CLIENT-CERT');
    expect(payload.client_key_pem).toBe('CLIENT-KEY');
    expect(payload.client_cert_passphrase).toBe('secret');

    const overridden = resolveTlsPayloadForUrl('https://other.local/api', false);
    expect(overridden.verify_ssl).toBe(false);
    expect(overridden.client_cert_pem).toBeUndefined();
  });
});
