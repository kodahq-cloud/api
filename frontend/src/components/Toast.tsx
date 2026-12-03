import React, { createContext, useContext, useState, useCallback } from 'react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, durationMs?: number) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  warning: (message: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', durationMs: number = 3000) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);

      if (durationMs > 0) {
        setTimeout(() => {
          removeToast(id);
        }, durationMs);
      }
    },
    [removeToast]
  );

  const success = useCallback((msg: string) => showToast(msg, 'success'), [showToast]);
  const error = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const info = useCallback((msg: string) => showToast(msg, 'info'), [showToast]);
  const warning = useCallback((msg: string) => showToast(msg, 'warning'), [showToast]);

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, warning }}>
      {children}
      {/* Floating Toast Notification Container */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none max-w-sm w-full select-none">
        {toasts.map((toast) => {
          let icon = 'info';
          let borderClass = 'border-outline-variant';
          let bgClass = 'bg-surface-container-high';
          let textClass = 'text-on-surface';
          let iconColor = 'text-primary';

          if (toast.type === 'success') {
            icon = 'check_circle';
            borderClass = 'border-emerald-500/30';
            iconColor = 'text-emerald-500';
          } else if (toast.type === 'error') {
            icon = 'error';
            borderClass = 'border-error/30';
            iconColor = 'text-error';
          } else if (toast.type === 'warning') {
            icon = 'warning';
            borderClass = 'border-amber-500/30';
            iconColor = 'text-amber-500';
          }

          return (
            <div
              key={toast.id}
              data-testid={`toast-${toast.type}`}
              className={`pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border ${borderClass} ${bgClass} ${textClass} shadow-xl backdrop-blur-md animate-slide-up`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={`material-symbols-outlined text-[18px] ${iconColor} shrink-0`}>
                  {icon}
                </span>
                <p className="text-xs font-medium leading-tight truncate">{toast.message}</p>
              </div>

              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="text-on-surface-variant hover:text-on-surface transition-colors p-0.5 rounded hover:bg-surface-container-highest cursor-pointer shrink-0"
                title="Dismiss"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextType => {
  const context = useContext(ToastContext);
  if (!context) {
    // Return a safe dummy fallback if outside provider
    return {
      showToast: () => {},
      success: () => {},
      error: () => {},
      info: () => {},
      warning: () => {},
    };
  }
  return context;
};
