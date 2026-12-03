import React from 'react';

interface GraphqlIconProps {
  className?: string;
  size?: number;
}

/**
 * Official GraphQL Hexagonal Vector Icon
 */
export const GraphqlIcon: React.FC<GraphqlIconProps> = ({ className = 'text-[#e535ab]', size = 14 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      style={{ minWidth: size, minHeight: size }}
      aria-label="GraphQL"
      {...({ title: 'GraphQL' } as any)}
    >
      {/* Outer Hexagon Outline */}
      <polygon
        points="50,11 84,30.5 84,69.5 50,89 16,69.5 16,30.5"
        stroke="currentColor"
        strokeWidth="6"
        fill="none"
      />
      {/* Inner Triangle 1 */}
      <polygon
        points="50,11 84,69.5 16,69.5"
        stroke="currentColor"
        strokeWidth="6"
        fill="none"
      />
      {/* Inner Triangle 2 */}
      <polygon
        points="50,89 84,30.5 16,30.5"
        stroke="currentColor"
        strokeWidth="6"
        fill="none"
      />
      {/* Nodes (Circles at 6 vertices) */}
      <circle cx="50" cy="11" r="7" fill="currentColor" />
      <circle cx="84" cy="30.5" r="7" fill="currentColor" />
      <circle cx="84" cy="69.5" r="7" fill="currentColor" />
      <circle cx="50" cy="89" r="7" fill="currentColor" />
      <circle cx="16" cy="69.5" r="7" fill="currentColor" />
      <circle cx="16" cy="30.5" r="7" fill="currentColor" />
    </svg>
  );
};
