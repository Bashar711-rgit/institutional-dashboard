/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: { sans: ['"IBM Plex Sans Arabic"', '"IBM Plex Sans"', 'system-ui', 'sans-serif'] },
      colors: {
        brand: {
          50: '#eef4fb', 100: '#d9e6f5', 200: '#b5cdea', 300: '#86acda', 400: '#5786c6',
          500: '#3868ad', 600: '#2a5291', 700: '#234276', 800: '#1f3961', 900: '#1b2f4f', 950: '#111d33',
        },
      },
      boxShadow: { card: '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)' },
    },
  },
  plugins: [],
};
