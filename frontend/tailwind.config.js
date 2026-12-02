/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        instamart: {
          50: '#eef4ff',
          100: '#dce8ff',
          200: '#c0d5ff',
          300: '#94b8ff',
          500: '#2563eb',
          600: '#1b45b4',
          700: '#15348d',
          800: '#0f276b',
          900: '#0a1c4f',
        },
        brand: {
          50: '#fff5ec',
          100: '#ffe7d1',
          200: '#ffd0a6',
          500: '#fc8019',
          600: '#ea6a08',
          700: '#c24f06',
        },
        fresh: {
          50: '#eefbf5',
          100: '#d5f5e5',
          500: '#1ba672',
          600: '#148f60',
          700: '#0f724d',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 2px 12px -2px rgba(15, 39, 107, 0.06), 0 1px 3px 0 rgba(15, 39, 107, 0.04)',
        'card-hover': '0 10px 25px -5px rgba(15, 39, 107, 0.10), 0 4px 10px -4px rgba(15, 39, 107, 0.05)',
      },
    },
  },
  plugins: [],
};
