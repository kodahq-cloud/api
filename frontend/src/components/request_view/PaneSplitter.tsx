import React from 'react';

interface PaneSplitterProps {
  layout: 'horizontal' | 'vertical';
  onStartDrag: (e: React.MouseEvent) => void;
  onResetRatio: () => void;
}

export const PaneSplitter: React.FC<PaneSplitterProps> = ({
  layout,
  onStartDrag,
  onResetRatio,
}) => {
  return (
    <div
      data-testid="pane-splitter"
      onMouseDown={onStartDrag}
      onDoubleClick={onResetRatio}
      className={`group relative flex items-center justify-center select-none z-10 transition-colors ${
        layout === 'horizontal'
          ? 'w-2 h-full cursor-col-resize hover:bg-primary/20 bg-outline-variant/30'
          : 'h-2 w-full cursor-row-resize hover:bg-primary/20 bg-outline-variant/30'
      }`}
      title="Drag to resize pane, double-click to reset 50/50"
    >
      <div
        className={`rounded-full bg-outline-variant group-hover:bg-primary transition-colors ${
          layout === 'horizontal' ? 'w-0.5 h-6' : 'h-0.5 w-6'
        }`}
      />
    </div>
  );
};
