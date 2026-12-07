/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import EventEmitter from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScanClient } from './scan-client.js';
import { decode, encode, type Request, type Response } from './scan-protocols.js';

type TestSocket = EventEmitter & {
    setEncoding: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
};

const mocks = vi.hoisted(() => ({
    connect: vi.fn(),
    lineListener: undefined as ((line: string) => void) | undefined,
    socket: undefined as TestSocket | undefined,
    responseFor: undefined as ((request: Request) => Response) | undefined,
}));

vi.mock('node:net', () => ({
    default: {
        connect: (...args: unknown[]): unknown => mocks.connect(...args),
    },
}));

vi.mock('node:readline', () => ({
    default: {
        createInterface: vi.fn(() => ({
            on: vi.fn((event: string, listener: (line: string) => void) => {
                if (event === 'line') {
                    mocks.lineListener = listener;
                }
            }),
        })),
    },
}));

vi.mock('aas-package', () => ({
    createEndpoint: vi.fn((name: string) => `/tmp/${name}.sock`),
}));

describe('ScanClient', () => {
    function createSocket(): TestSocket {
        const socket = Object.assign(new EventEmitter(), {
            setEncoding: vi.fn(),
            write: vi.fn(),
            end: vi.fn(),
            destroy: vi.fn(),
        });

        socket.write.mockImplementation((line: string) => {
            const request = decode<Request>(line.trim());
            const response = mocks.responseFor?.(request) ?? {
                id: request.id,
                type: 'result',
                result: request.type === 'ping' ? 'pong' : undefined,
            };

            queueMicrotask(() => mocks.lineListener?.(encode(response)));
            return true;
        });

        return socket;
    }

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.lineListener = undefined;
        mocks.responseFor = (request: Request): Response => ({
            id: request.id,
            type: 'result',
            result: request.type === 'ping' ? 'pong' : undefined,
        });
        mocks.connect.mockImplementation(() => {
            const socket = createSocket();
            mocks.socket = socket;
            queueMicrotask(() => socket.emit('connect'));
            return socket;
        });
    });

    async function connect(): Promise<{ client: ScanClient; socket: TestSocket }> {
        const client = await ScanClient.connect();
        expect(mocks.socket).toBeDefined();
        return { client, socket: mocks.socket as TestSocket };
    }

    it('connects to the AAS scan endpoint and configures the socket', async () => {
        const { client, socket } = await connect();

        expect(client).toBeInstanceOf(ScanClient);
        expect(mocks.connect).toHaveBeenCalledWith('/tmp/aas-scan.sock');
        expect(socket.setEncoding).toHaveBeenCalledWith('utf8');
    });

    it('sends ping requests and returns pong', async () => {
        const { client, socket } = await connect();

        await expect(client.ping()).resolves.toBe('pong');

        const line = socket.write.mock.calls[0][0] as string;
        expect(decode<Request>(line.trim())).toMatchObject({ id: 1, type: 'ping' });
    });

    it('sends scan requests', async () => {
        const { client, socket } = await connect();

        await expect(client.startScan('https://example.com')).resolves.toBeUndefined();

        const line = socket.write.mock.calls[0][0] as string;
        expect(decode<Request>(line.trim())).toMatchObject({
            id: 1,
            type: 'scan',
            endpoint: 'https://example.com',
        });
    });

    it('rejects server errors and preserves their code', async () => {
        const { client } = await connect();
        mocks.responseFor = (request: Request): Response => ({
            id: request.id,
            type: 'error',
            error: { message: 'scan failed', code: 'SCAN_ERROR' },
        });

        await expect(client.ping()).rejects.toMatchObject({
            message: 'scan failed',
            code: 'SCAN_ERROR',
        });
    });

    it('queues requests until the preceding response arrives', async () => {
        const { client, socket } = await connect();

        await expect(client.ping()).resolves.toBe('pong');
        await expect(client.ping()).resolves.toBe('pong');
        expect(socket.write).toHaveBeenCalledTimes(2);
    });

    it('rejects pending requests when the socket closes', async () => {
        const { client, socket } = await connect();
        socket.write.mockImplementation(() => true);
        const ping = client.ping();
        await vi.waitFor(() => expect(socket.write).toHaveBeenCalledTimes(1));

        socket.emit('close');

        await expect(ping).rejects.toThrow('Connection closed');
    });

    it('rejects an in-flight request when the socket reports an error', async () => {
        const { client, socket } = await connect();
        socket.write.mockImplementation(() => true);
        const ping = client.ping();
        await vi.waitFor(() => expect(socket.write).toHaveBeenCalledTimes(1));

        socket.emit('error', new Error('socket failure'));

        await expect(ping).rejects.toThrow('socket failure');
    });

    it('ignores responses with unknown request ids', async () => {
        const { client, socket } = await connect();
        mocks.lineListener?.(encode({ id: 999, type: 'result', result: 'ignored' }));

        socket.write.mockImplementation((line: string) => {
            const request = decode<Request>(line.trim());
            mocks.lineListener?.(encode({ id: request.id, type: 'result', result: 'pong' }));
            return true;
        });

        await expect(client.ping()).resolves.toBe('pong');
    });

    it('ignores scan events', async () => {
        const { client, socket } = await connect();
        mocks.lineListener?.(
            encode({
                type: 'event',
                event: {
                    type: 'Progress',
                    start: 123,
                    progress: 50,
                    endpoint: 'Endpoint 1',
                    shellCount: 1,
                    submodelCount: 2,
                },
            }),
        );

        await expect(client.ping()).resolves.toBe('pong');
        expect(socket.write).toHaveBeenCalledTimes(1);
    });

    it('ends the socket when disposed', async () => {
        const { client, socket } = await connect();

        client.dispose();

        expect(socket.end).toHaveBeenCalledTimes(1);
    });

    it('rejects a connection attempt without retries', async () => {
        mocks.connect.mockImplementation(() => {
            const socket = createSocket();
            queueMicrotask(() => socket.emit('error', new Error('connection refused')));
            return socket;
        });

        await expect(ScanClient.connect(0)).rejects.toThrow('connection refused');
    });
});
