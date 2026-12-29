import React, { useState, useEffect, useMemo } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../core/ui';
import { ApiRequestItem } from '../../types/request';
import { useI18n } from '../../utils/i18n';
import { mockPathFromUrl, statusColorClass } from '../../utils/mockResponses';
import { StartMockServer, StopMockServer, GetMockServerStatus } from '../../../bindings/github.com/kodahq-cloud/api/app';

interface MockServerModalProps {
  isOpen: boolean;
  activeProjectId: string;
  projectName: string;
  requests: ApiRequestItem[];
  readOnly?: boolean;
  onClose: () => void;
  /** Opens the mock response editor for a request. */
  onEditMock?: (req: ApiRequestItem) => void;
  /** Deletes all mock responses for a request. */
  onDeleteMock?: (req: ApiRequestItem) => Promise<void> | void;
}

export const MockServerModal: React.FC<MockServerModalProps> = ({
  isOpen,
  activeProjectId,
  projectName,
  requests,
  readOnly = false,
  onClose,
  onEditMock,
  onDeleteMock,
}) => {
  const { t } = useI18n();
  const mockedRequests = useMemo(
    () => requests.filter((r) => (r.mockResponses?.length || 0) > 0),
    [requests]
  );
  const [isRunning, setIsRunning] = useState(false);
  const [port, setPort] = useState<number>(9999);
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      checkStatus();
    }
  }, [isOpen]);

  const checkStatus = async () => {
    try {
      if (typeof GetMockServerStatus === 'function') {
        const res = await GetMockServerStatus();
        if (res) {
          setIsRunning(Boolean(res.running));
          if (res.port && typeof res.port === 'number') {
            setPort(res.port);
          }
        }
      }
    } catch (err) {
      console.warn('Could not query mock server status:', err);
    }
  };

  if (!isOpen) return null;

  const mockBaseUrl = `http://127.0.0.1:${port}`;

  const handleStart = async () => {
    setIsLoading(true);
    setStatusMessage(null);
    try {
      if (typeof StartMockServer === 'function') {
        await StartMockServer(activeProjectId, port);
        setIsRunning(true);
        setStatusMessage(`Mock server started successfully on ${mockBaseUrl}`);
      }
    } catch (err: any) {
      setStatusMessage(err?.message || 'Failed to start mock server');
    } finally {
      setIsLoading(false);
    }
  };

  const handleStop = async () => {
    setIsLoading(true);
    setStatusMessage(null);
    try {
      if (typeof StopMockServer === 'function') {
        await StopMockServer();
        setIsRunning(false);
        setStatusMessage('Mock server stopped');
      }
    } catch (err: any) {
      setStatusMessage(err?.message || 'Failed to stop mock server');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyBaseUrl = async () => {
    try {
      await navigator.clipboard.writeText(mockBaseUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      overlayClassName="z-50 animate-fade-in"
      className="w-full max-w-2xl bg-surface border-outline-variant rounded-2xl shadow-2xl max-h-[85vh]"
    >
      {/* Header */}
      <DialogHeader className="px-6 py-4 border-outline-variant/60 bg-surface-container-low">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-primary text-icon-lg">dns</span>
          <div>
            <DialogTitle className="text-sm font-bold text-on-surface">Local Mock Server</DialogTitle>
            <DialogDescription className="text-label text-on-surface-variant font-mono">
              {projectName} • Instant offline testing with local HTTP server
            </DialogDescription>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
        >
          <span className="material-symbols-outlined text-xl">close</span>
        </Button>
      </DialogHeader>

      {/* Body */}
      <DialogBody className="p-6 space-y-4">
          {/* Status Card */}
          <div className="p-4 rounded-xl border border-outline-variant bg-surface-container-low flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`size-3.5 rounded-full ${
                  isRunning ? 'bg-success animate-pulse' : 'bg-outline'
                }`}
              />
              <div>
                <span className="text-xs font-bold text-on-surface">
                  Status: {isRunning ? 'Running' : 'Stopped'}
                </span>
                <p className="text-label text-on-surface-variant">
                  {isRunning
                    ? `Listening for incoming requests on ${mockBaseUrl}`
                    : 'Server is idle. Set port and start to listen.'}
                </p>
              </div>
            </div>

            {isRunning ? (
              <Button
                variant="destructive"
                onClick={handleStop}
                disabled={isLoading}
                className="bg-error hover:bg-error/90 text-on-error rounded-xl font-bold shadow-xs"
              >
                Stop Server
              </Button>
            ) : (
              <Button
                onClick={handleStart}
                disabled={isLoading}
                className="bg-primary hover:bg-primary/90 text-on-primary rounded-xl font-bold shadow-xs"
              >
                Start Server
              </Button>
            )}
          </div>

          {/* Port and Base URL Settings */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-label font-bold text-on-surface-variant uppercase tracking-wider block mb-1">
                Port
              </label>
              <input
                type="number"
                value={port}
                disabled={isRunning || isLoading}
                onChange={(e) => setPort(Number(e.target.value) || 9999)}
                className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-xl text-xs font-mono text-on-surface outline-hidden focus:border-primary disabled:opacity-50"
              />
            </div>

            <div>
              <label className="text-label font-bold text-on-surface-variant uppercase tracking-wider block mb-1">
                Mock Base URL
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={mockBaseUrl}
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-xl text-xs font-mono text-on-surface outline-hidden"
                />
                <button
                  type="button"
                  onClick={handleCopyBaseUrl}
                  className="p-2 bg-surface-container hover:bg-surface-container-high border border-outline-variant rounded-xl text-on-surface transition-colors cursor-pointer shrink-0"
                  title="Copy Base URL"
                >
                  <span className="material-symbols-outlined text-base">
                    {copied ? 'check' : 'content_copy'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {statusMessage && (
            <div className="p-2.5 bg-primary/10 border border-primary/20 rounded-xl text-xs text-primary flex items-center gap-2">
              <span className="material-symbols-outlined text-base">info</span>
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Configured Mock Endpoints */}
          <div>
            <label className="text-label font-bold text-on-surface-variant uppercase tracking-wider block mb-2">
              {t('mock.configuredEndpoints', 'Mocked Endpoints')} ({mockedRequests.length})
            </label>
            <div className="border border-outline-variant rounded-xl bg-surface-container-lowest divide-y divide-outline-variant/60 max-h-72 overflow-y-auto">
              {mockedRequests.length === 0 ? (
                <div className="p-4 text-center text-xs text-on-surface-variant space-y-1">
                  <p className="font-semibold text-on-surface">{t('mock.noneConfigured', 'No mock responses configured yet')}</p>
                  <p>{t('mock.noneConfiguredHint', 'Right-click a request in the sidebar and choose "Setup Mock Response".')}</p>
                </div>
              ) : (
                mockedRequests.map((r) => {
                  const mocks = r.mockResponses || [];
                  const active = mocks.find((m) => m.enabled);
                  return (
                    <div
                      role="button"
                      tabIndex={0}
                      key={r.id}
                      data-testid="mocked-endpoint-row"
                      onClick={() => onEditMock?.(r)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onEditMock?.(r);
                        }
                      }}
                      title={t('mock.editShortcut', 'Edit mock responses')}
                      className="w-full p-2.5 flex items-center justify-between gap-3 text-xs text-left hover:bg-surface-container cursor-pointer group outline-hidden focus-visible:bg-surface-container"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-bold text-primary text-label shrink-0">{r.method}</span>
                        <span className="font-mono text-on-surface truncate">{mockPathFromUrl(r.url)}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-label text-on-surface-variant truncate max-w-[140px]">{r.name}</span>
                        {mocks.map((m) => (
                          <span
                            key={m.id}
                            title={m.name}
                            className={`px-1.5 py-0.5 rounded border font-mono text-2xs font-bold ${statusColorClass(m.status)} ${
                              m.enabled ? '' : 'opacity-40 line-through'
                            } ${active?.id === m.id ? 'ring-1 ring-current' : ''}`}
                          >
                            {m.status}
                          </span>
                        ))}
                        <span className="material-symbols-outlined text-base text-on-surface-variant group-hover:text-primary">edit</span>
                        {onDeleteMock && (
                          <button
                            type="button"
                            data-testid="mock-delete-endpoint-btn"
                            disabled={readOnly}
                            title={t('mock.deleteEndpoint', 'Delete mock')}
                            aria-label={t('mock.deleteEndpoint', 'Delete mock')}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteMock(r);
                            }}
                            className="p-1 rounded-md text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            <span className="material-symbols-outlined text-base">delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
      </DialogBody>

      {/* Footer */}
      <DialogFooter className="justify-between px-6 py-3 border-outline-variant/60 bg-surface-container-low text-xs text-on-surface-variant">
        <span>{t('mock.footerHint', 'Only endpoints with mock responses are served. Changes apply immediately, no restart needed.')}</span>
        <Button
          variant="outline"
          onClick={onClose}
          className="bg-surface-container-high hover:bg-surface-container-highest border-outline-variant rounded-xl text-on-surface font-semibold"
        >
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
};

