import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0a0e1a',
        surface: { 1: '#0f1422', 2: '#141b2d', 3: '#1b2440' },
        brand: { from: '#6366f1', to: '#22d3ee', indigo: '#818cf8', cyan: '#22d3ee' },
        ok: '#34d399',
        warn: '#fbbf24',
        danger: '#f87171',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: { xl: '14px', '2xl': '18px' },
      boxShadow: {
        glow: '0 0 0 1px rgba(99,102,241,0.4), 0 8px 30px -8px rgba(34,211,238,0.35)',
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 10px 30px -15px rgba(0,0,0,0.6)',
      },
    },
  },
  plugins: [],
};
export default config;
