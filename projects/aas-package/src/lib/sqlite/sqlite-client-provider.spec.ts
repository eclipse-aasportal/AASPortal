/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SqliteClientProvider } from './sqlite-client-provider.js';

const mocks = vi.hoisted(() => ({
    createEndpoint: vi.fn((file: string) => `endpoint:${file}`),
    connect: vi.fn<(endpoint: string) => Promise<unknown>>(),
}));

vi.mock('aas-package', () => ({
    createEndpoint: mocks.createEndpoint,
    SqliteClient: {
        connect: (endpoint: string): Promise<unknown> => mocks.connect(endpoint),
    },
}));

type TestClient = {
    ping: ReturnType<typeof vi.fn<() => Promise<string>>>;
    close: ReturnType<typeof vi.fn>;
};

function createClient(): TestClient {
    return {
        ping: vi.fn<() => Promise<string>>().mockResolvedValue('pong'),
        close: vi.fn(),
    };
}

describe('SqliteClientProvider', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.createEndpoint.mockImplementation(file => `endpoint:${file}`);
        mocks.connect.mockImplementation(async () => createClient());
    });

    it('connects once per file and returns the cached client', async () => {
        const provider = new SqliteClientProvider();
        const client = createClient();
        mocks.connect.mockResolvedValue(client);

        const first = await provider.getClient('database.sqlite');
        const second = await provider.getClient('database.sqlite');

        expect(first).toBe(client);
        expect(second).toBe(client);
        expect(mocks.createEndpoint).toHaveBeenCalledWith('database.sqlite');
        expect(mocks.connect).toHaveBeenCalledExactlyOnceWith('endpoint:database.sqlite');
        expect(client.ping).toHaveBeenCalledOnce();
    });

    it('creates a separate client for each file', async () => {
        const provider = new SqliteClientProvider();

        const first = await provider.getClient('first.sqlite');
        const second = await provider.getClient('second.sqlite');

        expect(first).not.toBe(second);
        expect(mocks.connect).toHaveBeenNthCalledWith(1, 'endpoint:first.sqlite');
        expect(mocks.connect).toHaveBeenNthCalledWith(2, 'endpoint:second.sqlite');
    });

    it('retries the connection when the initial ping fails', async () => {
        const provider = new SqliteClientProvider();
        const first = createClient();
        const second = createClient();
        const error = new Error('ping failed');
        first.ping.mockRejectedValueOnce(error);
        mocks.connect.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

        await expect(provider.getClient('database.sqlite')).rejects.toBe(error);
        await expect(provider.getClient('database.sqlite')).resolves.toBe(second);

        expect(mocks.connect).toHaveBeenCalledTimes(2);
        expect(second.ping).toHaveBeenCalledOnce();
    });

    it('closes cached clients on dispose and reconnects on the next request', async () => {
        const provider = new SqliteClientProvider();
        const first = createClient();
        const second = createClient();
        mocks.connect.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

        await provider.getClient('database.sqlite');
        await provider.dispose();

        expect(first.close).toHaveBeenCalledOnce();
        await expect(provider.getClient('database.sqlite')).resolves.toBe(second);
        expect(mocks.connect).toHaveBeenCalledTimes(2);
    });
});
