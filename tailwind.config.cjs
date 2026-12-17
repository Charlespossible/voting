/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./client/index.html', './client/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        page: '#E2EDE5', // security-paper green
        rule: '#B4CABB',
        text: '#14231A',
        muted: '#4B5F53',
        ink: { DEFAULT: '#46249B', dark: '#351A7A', wash: '#EEE9F9' }, // ballot ink
        danger: '#A3261C',
      },
      fontFamily: { sans: ['"Archivo Variable"', 'system-ui', 'sans-serif'] },
    },
  },
};
