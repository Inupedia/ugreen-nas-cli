import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', '../../tests/unit/**/*.test.ts', '../../tests/contract/**/*.test.ts'],
    environment: 'node',
    testTimeout: 15_000,
  },
})
