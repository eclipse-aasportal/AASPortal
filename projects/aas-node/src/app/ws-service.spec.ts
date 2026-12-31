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
import { WebSocket } from 'ws';
import { WsService } from './ws-service.js';
import { AAS_INDEX, AASIndex } from './index/aas-index.js';
import { createSpyObj } from '../test/mocks.js';
import { EndpointClientFactory } from './client/endpoint-client-factory.js';
import { AASEndpoint, AASEndpointAuth, IndexChangeMessage, LiveData } from 'aas-core';
import { EndpointClient } from './client/endpoint-client.js';
import { SocketSubscription } from './live/socket-subscription.js';

describe('WsService', () => {
    let service: WsService;
    let index: Mocked<AASIndex>;
    let factory: Mocked<EndpointClientFactory>;

    beforeEach(() => {
        index = createSpyObj<AASIndex>(['getEndpoint']);
        factory = createSpyObj<EndpointClientFactory>(['create']);
        vi.useFakeTimers();
        container.clearInstances();
        container.register(AAS_INDEX, { useValue: index });
        container.register(EndpointClientFactory, { useValue: factory });
        container.registerSingleton(WsService);

        service = container.resolve(WsService);
    });

    afterEach(() => {
        service.dispose();
        vi.useRealTimers();
    });

    it('should be created', () => {
        expect(service).toBeInstanceOf(WsService);
    });

    it('should registers a websocket connection', () => {
        const ws = createSpyObj<WebSocket>(['on']);
        const endpoints: AASEndpointAuth[] = [
            {
                name: 'endpoint 1',
                headers: { key: 'value' },
            },
        ];

        service.registerClient(ws, endpoints);
        expect(ws.on).toHaveBeenNthCalledWith(1, 'message', expect.any(Function));
        expect(ws.on).toHaveBeenNthCalledWith(2, 'close', expect.any(Function));
    });

    it('should handle websocket messages', async () => {
        const ws = createSpyObj<WebSocket>(['on']);
        const endpoints: AASEndpointAuth[] = [
            {
                name: 'endpoint 1',
                headers: { key: 'value' },
            },
        ];

        service.registerClient(ws, endpoints);
        const data: LiveData = {
            endpoint: 'endpoint 1',
            id: 'id1',
            address: 'address1',
            nodes: [
                {
                    nodeId: '123456',
                    valueType: 'xs:int',
                },
            ],
        };

        const endpoint: AASEndpoint = {
            name: 'endpoint 1',
            type: 'FileSystem',
            url: '/path/to/file',
        };

        index.getEndpoint.mockResolvedValue(endpoint);
        const client = createSpyObj<EndpointClient>(['createSubscription']);
        factory.create.mockReturnValue(client);
        const subscription = createSpyObj<SocketSubscription>(['open']);
        subscription.open.mockResolvedValue(void 0);
        client.createSubscription.mockReturnValue(subscription);

        const message = Buffer.from(JSON.stringify({ type: 'LiveData', data }));
        await service['onMessage']?.(ws, message);
        expect(index.getEndpoint).toHaveBeenCalledWith('endpoint 1');
        expect(factory.create).toHaveBeenCalledWith(endpoint, endpoints[0].headers);
        expect(client.createSubscription).toHaveBeenCalledWith(ws, data);
        expect(subscription.open).toHaveBeenCalled();
    });

    it('should handle websocket close', () => {
        const ws = createSpyObj<WebSocket>(['on', 'removeAllListeners']);
        const endpoints: AASEndpointAuth[] = [
            {
                name: 'endpoint 1',
                headers: { key: 'value' },
            },
        ];

        service.registerClient(ws, endpoints);
        service['onClose']?.(ws);
        expect(ws.removeAllListeners).toHaveBeenNthCalledWith(1, 'message');
        expect(ws.removeAllListeners).toHaveBeenNthCalledWith(2, 'close');
    });

    it('sends a broadcast message to all clients', async () => {
        const ws1 = createSpyObj<WebSocket>(['on', 'send']);
        const ws2 = createSpyObj<WebSocket>(['on', 'send']);
        const endpoints: AASEndpointAuth[] = [
            {
                name: 'endpoint 1',
                headers: { key: 'value' },
            },
        ];

        service.registerClient(ws1, endpoints);
        service.registerClient(ws2, endpoints);

        const message: IndexChangeMessage = { type: 'Cleared' };
        service.broadcast(message);

        await vi.advanceTimersByTimeAsync(1000);
        const payload = JSON.stringify({
            type: 'IndexChangeMessage[]',
            data: [message],
        });

        expect(ws1.send).toHaveBeenCalledWith(payload);
        expect(ws2.send).toHaveBeenCalledWith(payload);
    });
});
