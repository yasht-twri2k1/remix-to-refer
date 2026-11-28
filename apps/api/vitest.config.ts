import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Vite adds the "development" export condition, which loads graphql's __dev__ build while
// graphql-yoga (externalised) loads the production build. Two GraphQLError classes would break
// instanceof checks, so pin our imports to the same file Node resolves for yoga.
const graphqlDir = path.resolve(import.meta.dirname, '../../node_modules/graphql');

export default defineConfig({
  resolve: { alias: [{ find: /^graphql$/, replacement: path.join(graphqlDir, 'index.mjs') }] },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
