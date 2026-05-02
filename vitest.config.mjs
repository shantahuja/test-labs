import {defineConfig} from 'vitest/config';
import path from 'node:path';

/**
 * Unit tests for test-labs internal infrastructure (batch launcher,
 * cadence resolver, release config). E2E specs under tests/ are excluded
 * — those run via the Playwright batch launcher (`pnpm test`), not vitest.
 */
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    passWithNoTests: true,
    include: ['**/__tests__/**/*.test.{js,mjs,cjs}'],
    exclude: [
      '**/node_modules/**',
      'dist',
      'tests/**',
      'target/**',
      'playwright-report/**'
    ],
    reporters: [
      'default',
      [
        'junit',
        {
          outputFile: path.join(
            'target',
            'xunit-reports',
            'unit-tests.xml'
          )
        }
      ]
    ],
    outputFile: {
      json: '.vitest-results.json'
    }
  }
});
