import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Never expose secrets with a VITE_ prefix: Vite inlines those into the browser bundle.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/graphql': 'http://localhost:4000',
      '/og': 'http://localhost:4000',
      '/generated': 'http://localhost:4000',
    },
  },
});
