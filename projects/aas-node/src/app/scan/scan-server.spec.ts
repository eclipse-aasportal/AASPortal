/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import EventEmitter from 'node:events';
import type { Interface } from 'node:readline';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { decode, encode, type Request, type RequestPayload, type Response } from './scan-protocols.js';

type TestSocket = EventEmitter & {
    setEncoding: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
};

const mocks = vi.hoisted(() => ({
    listen: vi.fn(),
    existsSync: vi.fn(),
    unlinkSync: vi.fn(),
    processSend: vi.fn(),
    serverCallback: undefined as ((socket: TestSocket) => void) | undefined,
    scannerToken: Symbol('Scanner'),
    scanner: {
        handle: vi.fn(),
        on: vi.fn(),
    },
}));

vi.mock('tsyringe', () => ({
    container: {
        register: vi.fn(),
        resolve: vi.fn((token: unknown) => (token === mocks.scannerToken ? mocks.scanner : {})),
    },
    instanceCachingFactory: vi.fn((factory: () => unknown) => factory),
}));

vi.mock('node:fs', () => ({
    existsSync: mocks.existsSync,
    unlinkSync: mocks.unlinkSync,
}));

vi.mock('node:net', () => ({
    default: {
        createServer: vi.fn((callback: (socket: TestSocket) => void) => {
            mocks.serverCallback = callback;
            return { listen: mocks.listen };
        }),
    },
}));

vi.mock('node:readline', () => ({
    default: {
        createInterface: vi.fn(() => new EventEmitter()),
    },
}));

vi.mock('aas-core', () => ({
    noop: vi.fn(),
}));

vi.mock('aas-package', () => ({
    LOGGER: Symbol('LOGGER'),
    LogClient: vi.fn(),
}));

vi.mock('../index/aas-index.js', () => ({
    AAS_INDEX: Symbol('AAS_INDEX'),
}));

vi.mock('../index/mdb-index.js', () => ({
    MdbIndex: class MdbIndex {},
}));

vi.mock('../index/sqlite-index.js', () => ({
    SqliteIndex: class SqliteIndex {},
}));

vi.mock('../variable.js', () => ({
    Variable: class Variable {},
}));

vi.mock('./scanner.js', () => ({
    Scanner: mocks.scannerToken,
}));

describe('AAS scan server', () => {
    let socket: TestSocket;
    let lineListener: EventEmitter;

    beforeAll(async () => {
        mocks.existsSync.mockReturnValue(true);
        mocks.listen.mockImplementation((_endpoint: string, callback: () => void) => callback());
        process.env.SCAN_ENDPOINT = '/tmp/aas-scan.spec.sock';
        process.send = mocks.processSend as typeof process.send;
        await import('./scan-server.js');
    });

    beforeEach(async () => {
        socket = Object.assign(new EventEmitter(), {
            setEncoding: vi.fn(),
            write: vi.fn(),
        });
        lineListener = new EventEmitter();
        mocks.scanner.handle.mockImplementation(async (request: Request): Promise<unknown> => {
            return request.type === 'ping' ? 'pong' : null;
        });

        vi.mocked((await import('node:readline')).default.createInterface).mockImplementationOnce(
            () => lineListener as unknown as Interface,
        );

        mocks.serverCallback?.(socket);
    });

    afterAll(() => {
        delete process.env.SCAN_ENDPOINT;
        process.send = undefined;
    });

    async function send(payload: RequestPayload & { id?: number }): Promise<Response> {
        const request: Request = { ...payload, id: payload.id ?? 1 } as Request;
        lineListener.emit('line', encode(request));
        await vi.waitFor(() => expect(socket.write).toHaveBeenCalled());
        const line = vi.mocked(socket.write).mock.calls.at(-1)?.[0];
        expect(line).toBeTypeOf('string');
        return decode<Response>(String(line).trim());
    }

    it('removes an existing endpoint and reports ready', () => {
        expect(mocks.unlinkSync).toHaveBeenCalledWith('/tmp/aas-scan.spec.sock');
        expect(mocks.listen).toHaveBeenCalledWith('/tmp/aas-scan.spec.sock', expect.any(Function));
        expect(mocks.processSend).toHaveBeenCalledWith({
            type: 'ready',
            endpoint: '/tmp/aas-scan.spec.sock',
        });
    });

    it('answers ping requests', async () => {
        await expect(send({ type: 'ping', id: 7 })).resolves.toEqual({ id: 7, type: 'result', result: 'pong' });
    });

    it('returns null for unsupported requests', async () => {
        const request = { type: 'unknown', id: 3 } as unknown as Request;
        lineListener.emit('line', encode(request));

        await vi.waitFor(() => expect(socket.write).toHaveBeenCalled());
        expect(decode<Response>(String(vi.mocked(socket.write).mock.calls.at(-1)?.[0]).trim())).toEqual({
            id: 3,
            type: 'result',
            result: null,
        });
    });

    it('ignores blank lines', () => {
        lineListener.emit('line', '   ');
        expect(socket.write).not.toHaveBeenCalled();
    });

    it('reports invalid JSON', () => {
        lineListener.emit('line', '{');

        expect(decode<Response>(String(vi.mocked(socket.write).mock.calls.at(-1)?.[0]).trim())).toEqual({
            id: -1,
            type: 'error',
            error: { message: 'invalid JSON' },
        });
    });
});
