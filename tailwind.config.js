/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './src/**/*.hbs',
    './src/**/*.ts',
    './public/js/**/*.js',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        display: ['"Bricolage Grotesque"', '"Plus Jakarta Sans"', 'sans-serif'],
        serif: ['"Bricolage Grotesque"', 'Georgia', 'serif'],
        mono: ['"Geist Mono"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        brand: {
          50: '#ecfdf5',
          100: '#d1fae5',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
        },
        forest: {
          800: '#166534',
          900: '#14532d',
          950: '#052e16',
        },
        ink: '#0F172A',
        hazard: '#BE123C',
        caution: '#B45309',
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};
