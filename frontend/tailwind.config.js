/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: {
          DEFAULT: 'var(--bg-surface)',
          subtle: 'var(--bg-surface-subtle)',
          inverse: 'var(--bg-surface-inverse)',
        },
        tint: 'var(--bg-tint)',
        brand: {
          DEFAULT: 'var(--brand-primary)',
          hover: 'var(--brand-hover)',
          active: 'var(--brand-active)',
          primary: 'var(--brand-primary)',
          soft: 'var(--bg-primary-soft)',
          tint: 'var(--bg-tint)',
          border: 'var(--brand-border)',
        },
        ink: {
          primary: 'var(--text-primary)',
          strong: 'var(--text-strong)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
          subtle: 'var(--text-subtle)',
        },
        edge: {
          DEFAULT: 'var(--border-subtle)',
          hairline: 'var(--border-hairline)',
          subtle: 'var(--border-subtle)',
        },
        status: {
          success: 'var(--status-success)',
          'success-accent': 'var(--status-success-accent)',
          'success-soft': 'var(--status-success-soft)',
          'success-border': 'var(--status-success-border)',
          warning: 'var(--status-warning)',
          'warning-accent': 'var(--status-warning-accent)',
          'warning-soft': 'var(--status-warning-soft)',
          'warning-border': 'var(--status-warning-border)',
          danger: 'var(--status-danger)',
          'danger-hover': 'var(--status-danger-hover)',
          'danger-soft': 'var(--status-danger-soft)',
          'danger-border': 'var(--status-danger-border)',
        },
      },
      borderRadius: {
        lg: 'var(--radius-std)',
        md: 'var(--radius-option)',
        DEFAULT: 'var(--radius-option)',
        sm: 'var(--radius-sm)',
      },
      fontFamily: {
        sans: ['DM Sans', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'DM Sans', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        popover: 'var(--shadow-popover)',
        modal: 'var(--shadow-modal)',
        cta: 'var(--shadow-cta)',
        'card-hover': '0 12px 32px rgba(1, 69, 242, 0.14)',
        book: '0 16px 32px -6px rgba(1, 69, 242, 0.12), 0 6px 12px -4px rgba(10, 17, 40, 0.08)',
        page: '0 4px 12px -2px rgba(1, 69, 242, 0.08)',
      },
    },
  },
  plugins: [],
};
