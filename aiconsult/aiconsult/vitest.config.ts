import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'jsdom', include: ['task2-inbox/src/**/*.test.ts'] } });
