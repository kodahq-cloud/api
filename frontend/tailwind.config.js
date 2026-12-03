function withOpacity(variableName) {
  return ({ opacityValue }) => {
    if (opacityValue !== undefined) {
      return `rgb(var(${variableName}) / ${opacityValue})`;
    }
    return `rgb(var(${variableName}))`;
  };
}

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // Dynamic adaptive surfaces (Light & Dark)
        "surface": withOpacity('--color-surface'),
        "surface-dim": withOpacity('--color-surface-dim'),
        "surface-bright": withOpacity('--color-surface-bright'),
        "surface-container-lowest": withOpacity('--color-surface-container-lowest'),
        "surface-container-low": withOpacity('--color-surface-container-low'),
        "surface-container": withOpacity('--color-surface-container'),
        "surface-container-high": withOpacity('--color-surface-container-high'),
        "surface-container-highest": withOpacity('--color-surface-container-highest'),
        "surface-variant": withOpacity('--color-surface-variant'),

        // Text & Contrast
        "on-surface": withOpacity('--color-on-surface'),
        "on-surface-variant": withOpacity('--color-on-surface-variant'),
        "inverse-surface": withOpacity('--color-inverse-surface'),
        "inverse-on-surface": withOpacity('--color-inverse-on-surface'),

        // Borders & Dividers
        "outline": withOpacity('--color-outline'),
        "outline-variant": withOpacity('--color-outline-variant'),

        // Primary Accent: Koda API Vibrant Violet (#A855F7)
        "surface-tint": withOpacity('--color-surface-tint'),
        "primary": withOpacity('--color-primary'),
        "on-primary": withOpacity('--color-on-primary'),
        "primary-container": withOpacity('--color-primary-container'),
        "on-primary-container": withOpacity('--color-on-primary-container'),
        "inverse-primary": withOpacity('--color-inverse-primary'),
        "primary-fixed": withOpacity('--color-primary-fixed'),
        "primary-fixed-dim": withOpacity('--color-primary-fixed-dim'),
        "on-primary-fixed": withOpacity('--color-on-primary-fixed'),
        "on-primary-fixed-variant": withOpacity('--color-on-primary-fixed-variant'),

        // Secondary Accent: Modern Sky / Cyan Blue
        "secondary": withOpacity('--color-secondary'),
        "on-secondary": withOpacity('--color-on-secondary'),
        "secondary-container": withOpacity('--color-secondary-container'),
        "on-secondary-container": withOpacity('--color-on-secondary-container'),
        "secondary-fixed": withOpacity('--color-secondary-fixed'),
        "secondary-fixed-dim": withOpacity('--color-secondary-fixed-dim'),
        "on-secondary-fixed": withOpacity('--color-on-secondary-fixed'),
        "on-secondary-fixed-variant": withOpacity('--color-on-secondary-fixed-variant'),

        // Tertiary / Neutral Accents
        "tertiary": withOpacity('--color-tertiary'),
        "on-tertiary": withOpacity('--color-on-tertiary'),
        "tertiary-container": withOpacity('--color-tertiary-container'),
        "on-tertiary-container": withOpacity('--color-on-tertiary-container'),
        "tertiary-fixed": withOpacity('--color-tertiary-fixed'),
        "tertiary-fixed-dim": withOpacity('--color-tertiary-fixed-dim'),
        "on-tertiary-fixed": withOpacity('--color-on-tertiary-fixed'),
        "on-tertiary-fixed-variant": withOpacity('--color-on-tertiary-fixed-variant'),

        // Error & Danger states
        "error": withOpacity('--color-error'),
        "on-error": withOpacity('--color-on-error'),
        "error-container": withOpacity('--color-error-container'),
        "on-error-container": withOpacity('--color-on-error-container'),

        // Backgrounds
        "background": withOpacity('--color-background'),
        "on-background": withOpacity('--color-on-background'),
      },
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "sans-serif"],
        mono: ["'JetBrains Mono'", "ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
        "body-md": ["Inter", "sans-serif"],
        "body-sm": ["Inter", "sans-serif"],
        "headline-sm": ["Inter", "sans-serif"],
        "label-xs": ["Inter", "sans-serif"],
        "code-md": ["'JetBrains Mono'", "monospace"],
      },
      fontSize: {
        "label-xs": ["11px", { lineHeight: "16px", letterSpacing: "0.02em", fontWeight: "600" }],
        "body-sm": ["12px", { lineHeight: "18px", fontWeight: "400" }],
        "body-md": ["13px", { lineHeight: "20px", fontWeight: "400" }],
        "code-md": ["13px", { lineHeight: "20px", fontWeight: "400" }],
        "headline-sm": ["18px", { lineHeight: "24px", fontWeight: "600" }],
      },
      borderRadius: {
        DEFAULT: "0.375rem",
        sm: "0.25rem",
        md: "0.375rem",
        lg: "0.5rem",
        xl: "0.75rem",
        "2xl": "1rem",
        full: "9999px"
      },
      spacing: {
        unit: "4px",
        "element-gap": "8px",
        "container-padding": "12px",
        "panel-gutter": "1px",
        "sidebar-width": "240px"
      }
    },
  },
  plugins: [],
}
