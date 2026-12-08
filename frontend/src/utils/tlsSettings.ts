export interface ClientCertificateEntry {
  id: string;
  name?: string;
  host: string;
  port?: string;
  certPem: string;
  keyPem: string;
  passphrase?: string;
  enabled: boolean;
}

export interface TlsSettings {
  verifySSL: boolean;
  caCertPem: string;
  clientCertificates: ClientCertificateEntry[];
}

const TLS_SETTINGS_STORAGE_KEY = 'koda_tls_settings';

export const DEFAULT_TLS_SETTINGS: TlsSettings = {
  verifySSL: false,
  caCertPem: '',
  clientCertificates: [],
};

export function loadTlsSettings(): TlsSettings {
  try {
    const raw = localStorage.getItem(TLS_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TLS_SETTINGS, clientCertificates: [] };
    const parsed = JSON.parse(raw);
    return {
      verifySSL: typeof parsed.verifySSL === 'boolean' ? parsed.verifySSL : false,
      caCertPem: typeof parsed.caCertPem === 'string' ? parsed.caCertPem : '',
      clientCertificates: Array.isArray(parsed.clientCertificates) ? parsed.clientCertificates : [],
    };
  } catch {
    return { ...DEFAULT_TLS_SETTINGS, clientCertificates: [] };
  }
}

export function saveTlsSettings(settings: TlsSettings): void {
  localStorage.setItem(TLS_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

function hostMatchesPattern(hostname: string, pattern: string): boolean {
  const h = hostname.trim().toLowerCase();
  const p = pattern.trim().toLowerCase();
  if (!h || !p) return false;
  if (p === '*') return true;
  if (p.startsWith('*.')) {
    const suffix = p.slice(1); // .example.com
    return h.endsWith(suffix) && h.length > suffix.length;
  }
  return h === p;
}

export function matchClientCertificate(
  targetUrl: string,
  certificates: ClientCertificateEntry[]
): ClientCertificateEntry | undefined {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return undefined;
  }

  const hostname = parsed.hostname.toLowerCase();
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : parsed.protocol === 'http:' ? '80' : '');

  return certificates.find((cert) => {
    if (!cert.enabled) return false;
    if (!cert.certPem.trim() || !cert.keyPem.trim()) return false;
    if (!hostMatchesPattern(hostname, cert.host)) return false;
    if (cert.port && cert.port.trim() !== '' && cert.port.trim() !== port) {
      return false;
    }
    return true;
  });
}

export interface TlsHttpPayloadFields {
  verify_ssl: boolean;
  ca_cert_pem?: string;
  client_cert_pem?: string;
  client_key_pem?: string;
  client_cert_passphrase?: string;
}

export function resolveTlsPayloadForUrl(
  targetUrl: string,
  requestVerifySSL?: boolean
): TlsHttpPayloadFields {
  const settings = loadTlsSettings();
  const verifySSL = typeof requestVerifySSL === 'boolean' ? requestVerifySSL : settings.verifySSL;
  const result: TlsHttpPayloadFields = {
    verify_ssl: verifySSL,
  };

  if (settings.caCertPem.trim()) {
    result.ca_cert_pem = settings.caCertPem.trim();
  }

  const matchedCert = matchClientCertificate(targetUrl, settings.clientCertificates);
  if (matchedCert) {
    result.client_cert_pem = matchedCert.certPem.trim();
    result.client_key_pem = matchedCert.keyPem.trim();
    if (matchedCert.passphrase) {
      result.client_cert_passphrase = matchedCert.passphrase;
    }
  }

  return result;
}
