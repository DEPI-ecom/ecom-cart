import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/**/*.test.js'],
        env: {
            NODE_ENV: 'test',
            LOG_LEVEL: 'silent',
            DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
            JWT_SECRET: 'test-secret-that-is-at-least-32-characters-long',
            CATALOG_SERVICE_URL: 'http://catalog.test',
            DEFAULT_CURRENCY: 'usd'
        },
        coverage: { provider: 'v8', include: ['src/**/*.js'], exclude: ['src/server.js'], reporter: ['text', 'lcov'] }
    }
});
