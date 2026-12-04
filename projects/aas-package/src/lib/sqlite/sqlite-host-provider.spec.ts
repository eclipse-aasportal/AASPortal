/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SqliteHostProvider } from './sqlite-host-provider.js';

const mocks = vi.hoisted(() => ({
    createEndpoint: vi.fn((file: string) => `endpoint:${file}`),
    startSqliteHost: vi.fn<(file: string, endpoint: string) => Promise<unknown>>(),
}));

vi.mock('./sqlite-host', () => ({
    startSqliteHost: mocks.startSqliteHost,
}));

vi.mock('../utilities', () => ({
    createEndpoint: mocks.createEndpoint,
}));

type TestHost = {
    endpoint: string;
    stop: ReturnType<typeof vi.fn<() => Promise<void>>>;
};

function createHost(endpoint: string): TestHost {
    return {
        endpoint,
        stop: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };
}

describe('SqliteHostProvider', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.createEndpoint.mockImplementation(file => `endpoint:${file}`);
        mocks.startSqliteHost.mockImplementation(async (_file, endpoint) => createHost(endpoint));
    });

    it('starts once per endpoint and returns the cached host', async () => {
        const provider = new SqliteHostProvider();
        const host = createHost('endpoint:database.db');
        mocks.startSqliteHost.mockResolvedValue(host);

        const first = await provider.getHost('database.db');
        const second = await provider.getHost('database.db');

        expect(first).toBe(host);
        expect(second).toBe(host);
        expect(mocks.createEndpoint).toHaveBeenCalledWith('database.db');
        expect(mocks.startSqliteHost).toHaveBeenCalledExactlyOnceWith('database.db', 'endpoint:database.db');
    });

    it('retries starting the host when startup fails', async () => {
        const provider = new SqliteHostProvider();
        const host = createHost('endpoint:database.db');
        const error = new Error('startup failed');
        mocks.startSqliteHost.mockRejectedValueOnce(error).mockResolvedValueOnce(host);

        await expect(provider.getHost('database.db')).rejects.toBe(error);
        await expect(provider.getHost('database.db')).resolves.toBe(host);

        expect(mocks.startSqliteHost).toHaveBeenCalledTimes(2);
    });

    it('stops cached hosts on dispose and starts them again on the next request', async () => {
        const provider = new SqliteHostProvider();
        const first = createHost('endpoint:database.db');
        const second = createHost('endpoint:database.db');
        mocks.startSqliteHost.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

        await provider.getHost('database.db');
        await provider.dispose();

        expect(first.stop).toHaveBeenCalledOnce();
        await expect(provider.getHost('database.db')).resolves.toBe(second);
        expect(mocks.startSqliteHost).toHaveBeenCalledTimes(2);
    });

    it('waits for all hosts to stop before resolving dispose', async () => {
        const provider = new SqliteHostProvider();
        const host = createHost('endpoint:database.db');
        let finishStopping: (() => void) | undefined;
        host.stop.mockImplementation(
            () =>
                new Promise<void>(resolve => {
                    finishStopping = resolve;
                }),
        );
        mocks.startSqliteHost.mockResolvedValue(host);

        await provider.getHost('database.db');
        let disposed = false;
        const disposing = provider.dispose().then(() => {
            disposed = true;
        });

        await Promise.resolve();
        expect(host.stop).toHaveBeenCalledOnce();
        expect(disposed).toBe(false);
        finishStopping?.();
        await disposing;

        expect(disposed).toBe(true);
    });
});
