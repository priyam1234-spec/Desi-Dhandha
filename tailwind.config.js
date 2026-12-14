/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Baloo 2"', 'system-ui', 'sans-serif'],
        signboard: ['"Yatra One"', '"Baloo 2"', 'system-ui', 'sans-serif'],
      },
      colors: {
        felt: 'var(--felt)',
        feltdark: 'var(--felt-dark)',
        gold: 'var(--gold)',
        saffron: 'var(--saffron)',
        marigold: 'var(--marigold)',
        teal: 'var(--teal)',
        magenta: 'var(--magenta)',
        ink: 'var(--ink)',
        cream: 'var(--cream)',
        vermilion: 'var(--vermilion)',
        muted: 'var(--muted)',
      },
    },
  },
  plugins: [],
};