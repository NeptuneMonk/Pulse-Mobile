module.exports = {
  content: ['./src/**/*.{js,jsx}', './public/index.html'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        green: {
          50: '#f6f3ff',
          100: '#ece8f8',
          200: '#d5ccec',
          300: '#c4b6e4',
          400: '#c9b8ff',
          500: '#8d6cff',
          600: '#6A00FF',
          700: '#4b2a8f',
          800: '#2c1b52',
          900: '#1a1430',
          950: '#100e1c',
        },
      },
    },
  },
  plugins: [],
};
