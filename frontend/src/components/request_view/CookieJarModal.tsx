import React, { useState } from 'react';
import { CookieItem } from '../../types/request';
import { generateUUID } from '../../utils/uuid';

export interface CookieJarModalProps {
  isOpen: boolean;
  onClose: () => void;
  cookies: CookieItem[];
  saveCookiesToStorage?: (newCookies: CookieItem[]) => void;
  onSaveCookies?: (newCookies: CookieItem[]) => void;
  onSuccessToast?: (msg: string) => void;
  onErrorToast?: (msg: string) => void;
}

export const CookieJarModal: React.FC<CookieJarModalProps> = ({
  isOpen,
  onClose,
  cookies,
  saveCookiesToStorage,
  onSaveCookies,
  onSuccessToast,
  onErrorToast,
}) => {
  const [selectedCookieDomain, setSelectedCookieDomain] = useState<string | null>(null);
  const [cookieSearchQuery, setCookieSearchQuery] = useState('');
  const [cookieDomainSearch, setCookieDomainSearch] = useState('');
  const [isAddingCookie, setIsAddingCookie] = useState(false);
  const [editingCookie, setEditingCookie] = useState<CookieItem | null>(null);
  const [newCookieForm, setNewCookieForm] = useState<Partial<CookieItem>>({
    name: '',
    value: '',
    domain: '',
    path: '/',
    httpOnly: false,
    secure: false,
  });

  if (!isOpen) return null;

  // Collect distinct domains
  const domainMap = new Map<string, CookieItem[]>();
  cookies.forEach((c) => {
    const dom = (c.domain || 'localhost').toLowerCase();
    if (!domainMap.has(dom)) domainMap.set(dom, []);
    domainMap.get(dom)!.push(c);
  });

  const domains = Array.from(domainMap.keys());
  const activeDomain = selectedCookieDomain || (domains.length > 0 ? domains[0] : 'localhost');
  const domainCookies = (domainMap.get(activeDomain) || []).filter((c) => {
    if (!cookieSearchQuery) return true;
    const q = cookieSearchQuery.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.value.toLowerCase().includes(q) ||
      c.path.toLowerCase().includes(q)
    );
  });

  const filteredDomains = domains.filter((d) =>
    d.toLowerCase().includes(cookieDomainSearch.toLowerCase())
  );

  const handleClose = () => {
    onClose();
    setIsAddingCookie(false);
    setEditingCookie(null);
  };

  const persistCookies = (items: CookieItem[]) => {
    if (saveCookiesToStorage) saveCookiesToStorage(items);
    if (onSaveCookies) onSaveCookies(items);
  };

  const toastSuccess = (msg: string) => {
    if (onSuccessToast) onSuccessToast(msg);
  };

  const toastError = (msg: string) => {
    if (onErrorToast) onErrorToast(msg);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
      <div className="bg-surface border border-outline-variant rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-scale-up">
        {/* Header */}
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between bg-surface-container-low">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <span className="material-symbols-outlined text-[18px]">cookie</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-sm font-bold text-on-surface flex items-center gap-2">
                <span>Cookies Management</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container-high text-primary font-mono font-bold">
                  {cookies.length} {cookies.length === 1 ? 'cookie' : 'cookies'}
                </span>
              </h3>
              <p className="text-xs text-on-surface-variant">
                Manage cookies stored for this project. Matching cookies are automatically sent with API requests.
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="close-cookies-modal-btn"
            onClick={handleClose}
            className="p-1 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-lg transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Body: 2-Column Split */}
        <div className="flex-1 flex overflow-hidden min-h-[380px]">
          {/* Left Sidebar: Domains */}
          <div className="w-64 border-r border-outline-variant/60 bg-surface-container-low/40 flex flex-col shrink-0">
            <div className="p-3 border-b border-outline-variant/40 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-on-surface">
                <span>Domains ({domains.length})</span>
                {cookies.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Clear all cookies in the jar?')) {
                        persistCookies([]);
                        setSelectedCookieDomain(null);
                      }
                    }}
                    className="text-rose-400 hover:underline text-[10px] font-medium cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-2 top-1/2 -translate-y-1/2 text-[14px] text-on-surface-variant">
                  search
                </span>
                <input
                  type="text"
                  value={cookieDomainSearch}
                  onChange={(e) => setCookieDomainSearch(e.target.value)}
                  placeholder="Search domains..."
                  className="w-full bg-surface pl-7 pr-2 py-1 text-xs text-on-surface rounded-lg border border-outline-variant outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Domain List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredDomains.length === 0 ? (
                <div className="py-6 text-center text-xs text-on-surface-variant/60">
                  {domains.length === 0 ? 'No cookies stored yet' : 'No matching domain'}
                </div>
              ) : (
                filteredDomains.map((dom) => {
                  const count = domainMap.get(dom)?.length || 0;
                  const isSelected = activeDomain === dom;
                  return (
                    <div
                      key={dom}
                      onClick={() => {
                        setSelectedCookieDomain(dom);
                        setIsAddingCookie(false);
                        setEditingCookie(null);
                      }}
                      className={`group flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-primary/15 text-primary font-semibold border border-primary/20'
                          : 'text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      <span className="truncate flex-1 font-mono text-[11px]">{dom}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-surface-container-highest text-on-surface-variant font-mono">
                          {count}
                        </span>
                        <button
                          type="button"
                          title={`Delete all cookies for ${dom}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const filtered = cookies.filter(
                              (c) => (c.domain || 'localhost').toLowerCase() !== dom
                            );
                            persistCookies(filtered);
                            if (activeDomain === dom) {
                              setSelectedCookieDomain(
                                filtered.length > 0
                                  ? (filtered[0].domain || 'localhost').toLowerCase()
                                  : null
                              );
                            }
                          }}
                          className="opacity-0 group-hover:opacity-100 hover:text-rose-400 text-on-surface-variant p-0.5 rounded transition-all cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[13px]">delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add Domain Action */}
            <div className="p-2 border-t border-outline-variant/40">
              <button
                type="button"
                data-testid="add-domain-btn"
                onClick={() => {
                  const inputDom = window.prompt('Enter domain name (e.g. api.example.com or localhost):');
                  if (inputDom && inputDom.trim()) {
                    const cleanDom = inputDom.trim().toLowerCase();
                    setSelectedCookieDomain(cleanDom);
                    setIsAddingCookie(true);
                    setNewCookieForm({
                      name: '',
                      value: '',
                      domain: cleanDom,
                      path: '/',
                      httpOnly: false,
                      secure: false,
                    });
                  }
                }}
                className="w-full py-1.5 px-2 bg-surface-container hover:bg-surface-container-high border border-outline-variant text-primary rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                <span>Add Domain</span>
              </button>
            </div>
          </div>

          {/* Right Panel: Domain Cookies */}
          <div className="flex-1 flex flex-col overflow-hidden bg-surface">
            {/* Top Bar for Selected Domain */}
            <div className="p-3 border-b border-outline-variant/60 flex items-center justify-between gap-3 bg-surface-container-lowest">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[16px] text-amber-400">language</span>
                <span className="font-mono text-xs font-bold text-on-surface truncate">{activeDomain}</span>
                <span className="text-[10px] text-on-surface-variant font-sans">
                  ({domainCookies.length} {domainCookies.length === 1 ? 'cookie' : 'cookies'})
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative w-44">
                  <span className="material-symbols-outlined absolute left-2 top-1/2 -translate-y-1/2 text-[13px] text-on-surface-variant">
                    search
                  </span>
                  <input
                    type="text"
                    value={cookieSearchQuery}
                    onChange={(e) => setCookieSearchQuery(e.target.value)}
                    placeholder="Filter cookies..."
                    className="w-full bg-surface-container pl-6 pr-2 py-1 text-xs text-on-surface rounded-lg border border-outline-variant outline-none focus:border-primary"
                  />
                </div>

                <button
                  type="button"
                  data-testid="add-cookie-btn"
                  onClick={() => {
                    setIsAddingCookie(true);
                    setEditingCookie(null);
                    setNewCookieForm({
                      name: '',
                      value: '',
                      domain: activeDomain,
                      path: '/',
                      httpOnly: false,
                      secure: false,
                    });
                  }}
                  className="px-2.5 py-1 bg-primary text-on-primary rounded-lg text-xs font-semibold hover:bg-primary/90 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  <span>Add Cookie</span>
                </button>
              </div>
            </div>

            {/* Cookie Form (Add or Edit) */}
            {(isAddingCookie || editingCookie) && (
              <div className="p-4 bg-surface-container-low border-b border-outline-variant space-y-3 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-on-surface">
                    {editingCookie ? 'Edit Cookie' : `Add Cookie to ${activeDomain}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingCookie(false);
                      setEditingCookie(null);
                    }}
                    className="text-on-surface-variant hover:text-on-surface text-xs"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-semibold text-on-surface-variant uppercase mb-1">
                      Cookie Name *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. session_id"
                      value={newCookieForm.name || ''}
                      onChange={(e) => setNewCookieForm((prev) => ({ ...prev, name: e.target.value }))}
                      className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1.5 font-mono text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-on-surface-variant uppercase mb-1">
                      Cookie Value *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 1a2b3c4d5e"
                      value={newCookieForm.value || ''}
                      onChange={(e) => setNewCookieForm((prev) => ({ ...prev, value: e.target.value }))}
                      className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1.5 font-mono text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-on-surface-variant uppercase mb-1">
                      Domain
                    </label>
                    <input
                      type="text"
                      placeholder="Domain"
                      value={newCookieForm.domain || ''}
                      onChange={(e) => setNewCookieForm((prev) => ({ ...prev, domain: e.target.value }))}
                      className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1.5 font-mono text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-on-surface-variant uppercase mb-1">
                      Path
                    </label>
                    <input
                      type="text"
                      placeholder="/"
                      value={newCookieForm.path || '/'}
                      onChange={(e) => setNewCookieForm((prev) => ({ ...prev, path: e.target.value }))}
                      className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1.5 font-mono text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-on-surface-variant uppercase mb-1">
                      Expires (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 2026-12-31T23:59:59Z"
                      value={newCookieForm.expires || ''}
                      onChange={(e) => setNewCookieForm((prev) => ({ ...prev, expires: e.target.value }))}
                      className="w-full bg-surface border border-outline-variant rounded-lg px-2.5 py-1.5 font-mono text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </div>

                  <div className="flex items-center gap-4 pt-4">
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={!!newCookieForm.httpOnly}
                        onChange={(e) =>
                          setNewCookieForm((prev) => ({ ...prev, httpOnly: e.target.checked }))
                        }
                        className="rounded border-outline-variant text-primary focus:ring-primary w-3.5 h-3.5"
                      />
                      <span className="text-xs text-on-surface">HttpOnly</span>
                    </label>

                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={!!newCookieForm.secure}
                        onChange={(e) =>
                          setNewCookieForm((prev) => ({ ...prev, secure: e.target.checked }))
                        }
                        className="rounded border-outline-variant text-primary focus:ring-primary w-3.5 h-3.5"
                      />
                      <span className="text-xs text-on-surface">Secure</span>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingCookie(false);
                      setEditingCookie(null);
                    }}
                    className="px-3 py-1 border border-outline-variant text-on-surface-variant rounded-lg hover:text-on-surface text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newCookieForm.name || !newCookieForm.value) {
                        if (onErrorToast) onErrorToast('Cookie Name and Value are required');
                        return;
                      }
                      const targetDom = (newCookieForm.domain || activeDomain).toLowerCase();
                      const cookieData: CookieItem = {
                        id: editingCookie ? editingCookie.id : generateUUID(),
                        name: newCookieForm.name.trim(),
                        value: newCookieForm.value.trim(),
                        domain: targetDom,
                        path: newCookieForm.path || '/',
                        expires: newCookieForm.expires || undefined,
                        httpOnly: !!newCookieForm.httpOnly,
                        secure: !!newCookieForm.secure,
                        sameSite: newCookieForm.sameSite || 'Lax',
                        createdAt: editingCookie?.createdAt || new Date().toISOString(),
                      };

                      let updated = [...cookies];
                      if (editingCookie) {
                        updated = updated.map((c) => (c.id === editingCookie.id ? cookieData : c));
                      } else {
                        const existingIdx = updated.findIndex(
                          (c) =>
                            c.domain.toLowerCase() === cookieData.domain.toLowerCase() &&
                            c.name === cookieData.name &&
                            c.path === cookieData.path
                        );
                        if (existingIdx >= 0) {
                          updated[existingIdx] = cookieData;
                        } else {
                          updated.push(cookieData);
                        }
                      }

                      persistCookies(updated);
                      setSelectedCookieDomain(targetDom);
                      setIsAddingCookie(false);
                      setEditingCookie(null);
                      if (onSuccessToast) onSuccessToast(editingCookie ? 'Cookie updated.' : 'Cookie added to jar.');
                    }}
                    className="px-3.5 py-1 bg-primary text-on-primary rounded-lg font-semibold hover:bg-primary/90 shadow-2xs text-xs"
                  >
                    Save Cookie
                  </button>
                </div>
              </div>
            )}

            {/* Cookies List / Table */}
            <div className="flex-1 overflow-y-auto p-4">
              {domainCookies.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-surface-container flex items-center justify-center text-amber-400">
                    <span className="material-symbols-outlined text-[24px]">cookie</span>
                  </div>
                  <div className="text-xs font-semibold text-on-surface">No cookies found for {activeDomain}</div>
                  <p className="text-[11px] text-on-surface-variant max-w-xs">
                    {cookieSearchQuery
                      ? 'No cookies matching filter.'
                      : 'Cookies received from server responses or added manually will appear here.'}
                  </p>
                  {!isAddingCookie && !editingCookie && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingCookie(true);
                        setEditingCookie(null);
                        setNewCookieForm({
                          name: '',
                          value: '',
                          domain: activeDomain,
                          path: '/',
                          httpOnly: false,
                          secure: false,
                        });
                      }}
                      className="mt-2 px-3 py-1.5 bg-primary text-on-primary rounded-lg text-xs font-semibold hover:bg-primary/90 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                    >
                      <span className="material-symbols-outlined text-[14px]">add</span>
                      <span>Add First Cookie</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {domainCookies.map((cookie) => (
                    <div
                      key={cookie.id}
                      className="p-3 bg-surface-container-low border border-outline-variant/60 hover:border-outline-variant rounded-xl transition-all flex items-start justify-between gap-3 group shadow-2xs"
                    >
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-primary text-xs">{cookie.name}</span>
                          <span className="text-[10px] font-mono text-on-surface-variant px-1.5 py-0.2 rounded bg-surface-container-highest">
                            Path: {cookie.path}
                          </span>
                          {cookie.httpOnly && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 font-bold border border-amber-500/30">
                              HttpOnly
                            </span>
                          )}
                          {cookie.secure && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-400 font-bold border border-emerald-500/30">
                              Secure
                            </span>
                          )}
                          {cookie.expires && (
                            <span
                              className="text-[9px] text-on-surface-variant font-mono truncate max-w-[140px]"
                              title={`Expires: ${cookie.expires}`}
                            >
                              Exp: {cookie.expires}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-on-surface/90 break-all bg-surface px-2 py-1 rounded border border-outline-variant/40 select-all">
                          {cookie.value}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        <button
                          type="button"
                          title="Copy Value"
                          onClick={() => {
                            navigator.clipboard.writeText(cookie.value);
                            toastSuccess(`Copied ${cookie.name} value`);
                          }}
                          className="p-1 text-on-surface-variant hover:text-primary hover:bg-surface-container rounded transition-colors cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">content_copy</span>
                        </button>
                        <button
                          type="button"
                          title="Edit Cookie"
                          onClick={() => {
                            setEditingCookie(cookie);
                            setIsAddingCookie(false);
                            setNewCookieForm({ ...cookie });
                          }}
                          className="p-1 text-on-surface-variant hover:text-primary hover:bg-surface-container rounded transition-colors cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">edit</span>
                        </button>
                        <button
                          type="button"
                          title="Delete Cookie"
                          onClick={() => {
                            const updated = cookies.filter((c) => c.id !== cookie.id);
                            persistCookies(updated);
                            toastSuccess(`Deleted cookie ${cookie.name}`);
                          }}
                          className="p-1 text-on-surface-variant hover:text-rose-400 hover:bg-surface-container rounded transition-colors cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px]">delete</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-outline-variant flex items-center justify-between bg-surface-container-low text-xs">
          <div className="text-[11px] text-on-surface-variant">
            Total stored: <strong className="text-on-surface">{cookies.length}</strong> cookies across{' '}
            <strong className="text-on-surface">{domains.length}</strong> {domains.length === 1 ? 'domain' : 'domains'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-on-primary rounded-xl font-label-xs text-xs font-semibold transition-all shadow-2xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
