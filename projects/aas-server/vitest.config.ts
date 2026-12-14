import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        coverage: {
            enabled: true,
            include: ['src/app/**/*.ts'],
            reportsDirectory: './coverage',
            reporter: ['text-summary', 'json'],
            exclude: ['src/app/server.ts'],
        },
        environment: 'node',
        include: ['src/app/**/*.spec.ts'],
        outputFile: './coverage/coverage.xml',
        reporters: ['default', 'junit'],
    },
});
