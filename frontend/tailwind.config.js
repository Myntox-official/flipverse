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
        surface: 'var(--bg-surface)',
        tint: 'var(--bg-tint)',
        brand: {
          DEFAULT: 'var(--brand-primary)',
          hover: 'var(--brand-hover)',
          primary: 'var(--brand-primary)',
        },
        ink: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
        },
        edge: 'var(--border-subtle)',
      },
      fontFamily: {
        sans: ['DM Sans', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'DM Sans', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        card: '0 8px 24px rgba(1, 69, 242, 0.08)',
        'card-hover': '0 12px 32px rgba(1, 69, 242, 0.14)',
        book: '0 16px 32px -6px rgba(1, 69, 242, 0.12), 0 6px 12px -4px rgba(10, 17, 40, 0.08)',
        page: '0 4px 12px -2px rgba(1, 69, 242, 0.08)',
      },
    },
  },
  plugins: [],
};
