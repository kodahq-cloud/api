import React, { useState } from 'react';
import { RailTabType } from '../../types/request';

interface ActivityRailProps {
  activeTab: RailTabType;
  layout?: 'horizontal' | 'vertical';
  isSidebarCollapsed?: boolean;
  onSelectTab: (tab: RailTabType) => void;
  onBackHome: () => void;
  onOpenSettings: () => void;
  onOpenCookieJar?: () => void;
  onToggleLayout?: () => void;
  onToggleSidebar?: () => void;
}

interface RailButtonProps {
  label: string;
  onClick: () => void;
  active?: boolean;
  testId?: string;
  children: React.ReactNode;
}

const RailButton: React.FC<RailButtonProps> = ({
  label,
  onClick,
  active = false,
  testId,
  children,
}) => {
  const [showTooltip, setShowTooltip] = useState(false);

  return (
    <div
      className="relative flex items-center justify-center"
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <button
        type="button"
        data-testid={testId}
        aria-label={label}
        onClick={onClick}
        onFocus={() => setShowTooltip(true)}
        onBlur={() => setShowTooltip(false)}
        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
          active
            ? 'bg-primary/10 text-primary border border-primary/30 font-bold'
            : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        {children}
      </button>

      {showTooltip && (
        <div
          role="tooltip"
          className="absolute left-full ml-2.5 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-surface-container-highest text-on-surface border border-outline-variant text-[11px] font-medium whitespace-nowrap shadow-xl pointer-events-none z-50 animate-fade-in"
        >
          {label}
        </div>
      )}
    </div>
  );
};

export const ActivityRail: React.FC<ActivityRailProps> = ({
  activeTab,
  layout = 'horizontal',
  isSidebarCollapsed = false,
  onSelectTab,
  onBackHome,
  onOpenSettings,
  onOpenCookieJar,
  onToggleLayout,
  onToggleSidebar,
}) => {
  return (
    <div className="w-12 h-full bg-surface-container-lowest border-r border-outline-variant/60 flex flex-col justify-between items-center py-2 shrink-0 select-none z-30">
      {/* Top Icons */}
      <div className="flex flex-col items-center gap-2 w-full">
        <RailButton label="Home (Projects Overview)" onClick={onBackHome}>
          <span className="material-symbols-outlined text-[18px]">home</span>
        </RailButton>

        <div className="w-6 border-t border-outline-variant/50 my-1" />

        <RailButton
          label="Collections & Requests"
          active={activeTab === 'request'}
          onClick={() => onSelectTab('request')}
        >
          <span className="material-symbols-outlined text-[18px]">folder_copy</span>
        </RailButton>

        <RailButton
          label="Request History"
          active={activeTab === 'history'}
          onClick={() => onSelectTab('history')}
        >
          <span className="material-symbols-outlined text-[18px]">history</span>
        </RailButton>

        <RailButton
          label="Project Activity"
          testId="activity-rail-btn"
          active={activeTab === 'activity'}
          onClick={() => onSelectTab('activity')}
        >
          <span className="material-symbols-outlined text-[18px]">manage_history</span>
        </RailButton>

        <RailButton
          label="Import & Export"
          active={activeTab === 'import'}
          onClick={() => onSelectTab('import')}
        >
          <span className="material-symbols-outlined text-[18px]">import_export</span>
        </RailButton>
      </div>

      {/* Bottom Icons (Cookie Jar, Toggle Sidebar, Switch Layout, Settings) */}
      <div className="flex flex-col items-center gap-2">
        {onOpenCookieJar && (
          <RailButton
            label="Cookies Management"
            testId="manage-cookies-btn"
            onClick={onOpenCookieJar}
          >
            <span className="material-symbols-outlined text-[18px]">cookie</span>
          </RailButton>
        )}

        {onToggleSidebar && (
          <RailButton
            label={isSidebarCollapsed ? 'Expand Request Sidebar' : 'Collapse Request Sidebar'}
            testId="toggle-sidebar-btn"
            active={isSidebarCollapsed}
            onClick={onToggleSidebar}
          >
            <span className="material-symbols-outlined text-[18px]">
              {isSidebarCollapsed ? 'dock_to_left' : 'view_sidebar'}
            </span>
          </RailButton>
        )}

        {onToggleLayout && (
          <RailButton
            label={layout === 'horizontal' ? 'Switch to Top/Bottom layout' : 'Switch to Side-by-Side layout'}
            testId="toggle-layout-btn"
            onClick={onToggleLayout}
          >
            <span className="material-symbols-outlined text-[18px]">
              {layout === 'horizontal' ? 'splitscreen_top' : 'splitscreen_left'}
            </span>
          </RailButton>
        )}

        <RailButton label="Settings" onClick={onOpenSettings}>
          <span className="material-symbols-outlined text-[18px]">settings</span>
        </RailButton>
      </div>
    </div>
  );
};
