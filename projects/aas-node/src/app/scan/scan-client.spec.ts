/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { container } from 'tsyringe';
import { afterEach, beforeEach, describe, expect, it, Mocked, vi } from 'vitest';
import { EventEmitter } from 'events';
import net from 'net';
import readline from 'readline';
import { UpdateIndexStatus } from 'aas-core';
import { ScanClient } from './scan-client.js';
import { createSpyObj } from '../../test/mocks.js';
import { WsService } from '../ws-service.js';

describe('ScanClient', () => {
    let client: ScanClient;
    let socket: Mocked<net.Socket>;
    let wsService: Mocked<WsService>;
    let rl: Mocked<readline.Interface>;

    beforeEach(async () => {
        wsService = createSpyObj<WsService>(['broadcast']);

        container.clearInstances();
        container.register(WsService, { useValue: wsService });
        socket = Object.assign(new EventEmitter(), {
            setEncoding: vi.fn(),
            write: vi.fn(),
            end: vi.fn(),
            destroy: vi.fn(),
        }) as unknown as Mocked<net.Socket>;

        rl = createSpyObj<readline.Interface>(['on']);

        vi.spyOn(net, 'connect').mockReturnValue(socket);
        vi.spyOn(readline, 'createInterface').mockReturnValue(rl);
        const promise = ScanClient.connect();
        socket.emit('connect');
        client = await promise;
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.restoreAllMocks();
    });

    it('should be created', () => {
        expect(client).toBeInstanceOf(ScanClient);
    });

    it('send a ping request', async () => {
        client['send'] = vi.fn().mockResolvedValue('pong');
        await expect(client.ping()).resolves.toBe('pong');
        expect(client['send']).toHaveBeenCalledWith({ type: 'ping' });
    });

    it('should send a scan request', async () => {
        client['send'] = vi.fn().mockResolvedValue(void 0);
        await expect(client.startScan('endpoint1')).resolves.toBeUndefined();
        expect(client['send']).toHaveBeenCalledWith({ type: 'scan', endpoint: 'endpoint1' });
    });

    it('should send a cancel request', async () => {
        client['send'] = vi.fn().mockResolvedValue(void 0);
        await expect(client.cancelScan('endpoint1')).resolves.toBeUndefined();
        expect(client['send']).toHaveBeenCalledWith({ type: 'cancel', endpoint: 'endpoint1' });
    });

    it('should send a getStatus request', async () => {
        client['send'] = vi.fn().mockResolvedValue({
            status: 'idle',
            name: 'endpoint1',
        } satisfies UpdateIndexStatus);

        await expect(client.getStatus('endpoint1')).resolves.toEqual({
            status: 'idle',
            name: 'endpoint1',
        });

        expect(client['send']).toHaveBeenCalledWith({ type: 'getStatus', endpoint: 'endpoint1' });
    });

    it('should dispose the client', () => {
        client.dispose();
        expect(socket.end).toHaveBeenCalled();
    });
});
