import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  // This repository is deployed as a project site:
  // https://souravsviswajith.github.io/infralab.github.io/
  // Keep local development and non-Pages deployments at the root.
  base: process.env.GITHUB_ACTIONS === 'true' ? '/infralab.github.io/' : '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@infralab/event-contracts': path.resolve(import.meta.dirname, 'packages/event-contracts/src/index.ts'),
      '@infralab/domain-models': path.resolve(import.meta.dirname, 'packages/domain-models/src/index.ts'),
      '@infralab/simulation-contracts': path.resolve(import.meta.dirname, 'packages/simulation-contracts/src/index.ts'),
      '@infralab/simulation-core': path.resolve(import.meta.dirname, 'runtime/simulation-core/src/index.ts'),
      '@infralab/command-runtime': path.resolve(import.meta.dirname, 'packages/command-runtime/src/index.ts'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
