/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import EventEmitter from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startScanHost } from './scan-host.js';

type TestChild = EventEmitter & {
    kill: ReturnType<typeof vi.fn>;
};

const mocks = vi.hoisted(() => ({
    fork: vi.fn(),
    createEndpoint: vi.fn((name: string) => `/tmp/${name}.sock`),
}));

vi.mock('child_process', () => ({
    fork: mocks.fork,
}));

vi.mock('node:child_process', () => ({
    fork: mocks.fork,
}));

vi.mock('aas-package', () => ({
    createEndpoint: mocks.createEndpoint,
}));

describe('startScanHost', () => {
    let child: TestChild;

    beforeEach(() => {
        vi.clearAllMocks();
        child = Object.assign(new EventEmitter(), {
            kill: vi.fn((signal: string) => {
                queueMicrotask(() => child.emit('exit', 0));
                return signal === 'SIGTERM';
            }),
        });
        mocks.fork.mockReturnValue(child);
    });

    it('forks the scan server and waits for readiness', async () => {
        const startup = startScanHost();
        let ready = false;
        void startup.then(() => {
            ready = true;
        });

        expect(mocks.createEndpoint).toHaveBeenCalledWith('aas-scan');
        expect(mocks.fork).toHaveBeenCalledOnce();
        const modulePath = mocks.fork.mock.calls[0][0] as string;
        expect(modulePath).toMatch(/scan-server\.js$/);
        expect(mocks.fork.mock.calls[0][1]).toMatchObject({
            env: expect.objectContaining({ SCAN_ENDPOINT: '/tmp/aas-scan.sock' }),
            stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        });

        await Promise.resolve();
        expect(ready).toBe(false);

        child.emit('message', { type: 'ready', endpoint: '/tmp/aas-scan.sock' });
        const host = await startup;
        expect(host.endpoint).toBe('/tmp/aas-scan.sock');
        expect(host.child).toBe(child);
    });

    it('rejects when the child sends an unexpected message', async () => {
        const startup = startScanHost();
        child.emit('message', { type: 'unexpected' });

        await expect(startup).rejects.toThrow('unexpected message');
    });

    it.each([23, null])('rejects if the child exits before readiness with code %s', async code => {
        const startup = startScanHost();
        child.emit('exit', code);

        await expect(startup).rejects.toThrow(`scan-server : ${code}`);
    });

    it('sends SIGTERM and resolves after the child exits', async () => {
        const startup = startScanHost();
        child.emit('message', { type: 'ready', endpoint: '/tmp/aas-scan.sock' });
        const host = await startup;

        await expect(host.dispose()).resolves.toBeUndefined();

        expect(child.kill).toHaveBeenCalledExactlyOnceWith('SIGTERM');
    });

    it('waits for exit instead of resolving immediately', async () => {
        child.kill.mockReturnValue(false);
        const startup = startScanHost();
        child.emit('message', { type: 'ready', endpoint: '/tmp/aas-scan.sock' });
        const host = await startup;

        let disposed = false;
        const disposing = host.dispose()?.then(() => {
            disposed = true;
        });

        await Promise.resolve();
        expect(child.kill).toHaveBeenCalledExactlyOnceWith('SIGTERM');
        expect(disposed).toBe(false);

        child.emit('exit', 0);
        await expect(disposing).resolves.toBeUndefined();
        expect(disposed).toBe(true);
    });

    it('returns the child process on a successful start', async () => {
        const startup = startScanHost();
        child.emit('message', { type: 'ready', endpoint: '/tmp/aas-scan.sock' });
        const host = await startup;

        expect(host.child).toBe(child);
    });
});
