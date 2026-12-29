import React, { useState, useEffect, useCallback } from 'react';
import { Window, System } from '@wailsio/runtime';

export const dragStyle = { '--wails-draggable': 'drag' } as React.CSSProperties;
export const noDragStyle = { '--wails-draggable': 'no-drag' } as React.CSSProperties;

export const isMobile = (() => {
  try {
    if (System?.IsMobile?.() || System?.IsAndroid?.() || System?.IsIOS?.()) return true;
    if (System?.IsMac?.() || System?.IsLinux?.() || System?.IsWindows?.()) return false;
  } catch {
    // fallback to navigator
  }
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.userAgent || ''} ${navigator.platform || ''}`;
    return /Android|iPhone|iPad|iPod/i.test(ua);
  }
  return false;
})();

export function detectControlsOnLeft(): boolean {
  if (isMobile) return false;
  try {
    if (System?.IsMac?.() || System?.IsLinux?.()) return true;
    if (System?.IsWindows?.()) return false;
  } catch {
    // fallback to navigator
  }
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.userAgent || ''} ${navigator.platform || ''}`;
    if (/Mac|Linux|X11/i.test(ua) && !/Win/i.test(ua)) return true;
  }
  return false;
}

export function useWindowControls() {
  const [isMaximised, setIsMaximised] = useState(false);
  const [controlsOnLeft] = useState(() => detectControlsOnLeft());

  useEffect(() => {
    let mounted = true;
    const syncMaximised = () => {
      try {
        const res = Window?.IsMaximised?.();
        if (res && typeof res.then === 'function') {
          res
            .then((val) => {
              if (mounted) setIsMaximised(Boolean(val));
            })
            .catch(() => {});
        }
      } catch {
        // ignore in non-wails/test environments
      }
    };

    syncMaximised();
    window.addEventListener('resize', syncMaximised);
    return () => {
      mounted = false;
      window.removeEventListener('resize', syncMaximised);
    };
  }, []);

  const handleMinimize = useCallback(async () => {
    try {
      await Window?.Minimise?.();
    } catch {
      // ignore
    }
  }, []);

  const handleToggleMaximize = useCallback(async () => {
    try {
      await Window?.ToggleMaximise?.();
      const max = await Window?.IsMaximised?.();
      setIsMaximised(Boolean(max));
    } catch {
      // ignore
    }
  }, []);

  const handleCloseWindow = useCallback(async () => {
    try {
      await Window?.Close?.();
    } catch {
      // ignore
    }
  }, []);

  return {
    isMaximised,
    controlsOnLeft,
    handleMinimize,
    handleToggleMaximize,
    handleCloseWindow,
  };
}

interface WindowControlsProps {
  isMaximised: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  showDivider?: boolean;
}

export const TrafficLightControls: React.FC<WindowControlsProps> = ({
  isMaximised,
  onMinimize,
  onToggleMaximize,
  onClose,
  showDivider = true,
}) => (
  <div className="flex items-center gap-3 shrink-0" style={noDragStyle}>
    <div className="group/traffic flex items-center gap-2 pr-0.5">
      <button
        type="button"
        onClick={onClose}
        className="flex size-3 items-center justify-center rounded-full bg-window-close hover:bg-window-close/90 text-black/80 transition-opacity cursor-pointer"
        title="Close"
        aria-label="Close window"
      >
        <svg
          viewBox="0 0 12 12"
          className="size-2 opacity-0 group-hover/traffic:opacity-100 transition-opacity"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onMinimize}
        className="flex size-3 items-center justify-center rounded-full bg-window-min hover:bg-window-min/90 text-black/80 transition-opacity cursor-pointer"
        title="Minimize"
        aria-label="Minimize window"
      >
        <svg
          viewBox="0 0 12 12"
          className="size-2 opacity-0 group-hover/traffic:opacity-100 transition-opacity"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M2 6h8" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onToggleMaximize}
        className="flex size-3 items-center justify-center rounded-full bg-window-max hover:bg-window-max/90 text-black/80 transition-opacity cursor-pointer"
        title={isMaximised ? 'Restore' : 'Zoom / Maximize'}
        aria-label={isMaximised ? 'Restore window' : 'Maximize window'}
      >
        <svg
          viewBox="0 0 12 12"
          className="size-1.5 opacity-0 group-hover/traffic:opacity-100 transition-opacity"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M7.5 1.5h3v3M4.5 10.5h-3v-3M10.5 1.5L7 5M1.5 10.5L5 7" />
        </svg>
      </button>
    </div>
    {showDivider && <div className="h-4 w-px bg-outline-variant/60" />}
  </div>
);

export const WindowsWindowControls: React.FC<WindowControlsProps> = ({
  isMaximised,
  onMinimize,
  onToggleMaximize,
  onClose,
}) => (
  <div
    className="flex items-center h-full border-l border-outline-variant/60 shrink-0"
    style={noDragStyle}
  >
    <button
      type="button"
      onClick={onMinimize}
      className="flex h-full w-11 items-center justify-center text-on-surface-variant hover:bg-white/[0.07] hover:text-on-surface transition-colors cursor-pointer"
      title="Minimize"
      aria-label="Minimize window"
    >
      <svg viewBox="0 0 12 12" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.2">
        <path d="M2 6h8" />
      </svg>
    </button>

    <button
      type="button"
      onClick={onToggleMaximize}
      className="flex h-full w-11 items-center justify-center text-on-surface-variant hover:bg-white/[0.07] hover:text-on-surface transition-colors cursor-pointer"
      title={isMaximised ? 'Restore' : 'Maximize'}
      aria-label={isMaximised ? 'Restore window' : 'Maximize window'}
    >
      {isMaximised ? (
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.2">
          <rect x="2" y="4" width="6" height="6" />
          <path d="M4 4V2h6v6H8" />
        </svg>
      ) : (
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.2">
          <rect x="2" y="2" width="8" height="8" />
        </svg>
      )}
    </button>

    <button
      type="button"
      onClick={onClose}
      className="flex h-full w-11 items-center justify-center text-on-surface-variant hover:bg-destructive hover:text-white transition-colors cursor-pointer"
      title="Close"
      aria-label="Close window"
    >
      <svg
        viewBox="0 0 12 12"
        className="size-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      >
        <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
      </svg>
    </button>
  </div>
);

export const FramelessTitleBar: React.FC = () => {
  const {
    isMaximised,
    controlsOnLeft,
    handleMinimize,
    handleToggleMaximize,
    handleCloseWindow,
  } = useWindowControls();

  return (
    <div
      style={dragStyle}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget) {
          handleToggleMaximize();
        }
      }}
      className={`fixed top-0 left-0 right-0 h-10 flex items-center justify-between z-40 select-none ${
        controlsOnLeft ? 'px-3' : 'pl-3 pr-0'
      }`}
    >
      <div className="flex items-center h-full">
        {controlsOnLeft && (
          <TrafficLightControls
            isMaximised={isMaximised}
            onMinimize={handleMinimize}
            onToggleMaximize={handleToggleMaximize}
            onClose={handleCloseWindow}
            showDivider={false}
          />
        )}
      </div>
      <div className="flex items-center h-full">
        {!controlsOnLeft && (
          <WindowsWindowControls
            isMaximised={isMaximised}
            onMinimize={handleMinimize}
            onToggleMaximize={handleToggleMaximize}
            onClose={handleCloseWindow}
          />
        )}
      </div>
    </div>
  );
};
