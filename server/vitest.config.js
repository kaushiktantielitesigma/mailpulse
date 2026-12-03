import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 60000,
    hookTimeout: 120000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123',
      IGNORE_OPENS_WITHIN_SECONDS: '0',
      API_BASE_URL: 'https://api.example.test',
    },
  },
})
