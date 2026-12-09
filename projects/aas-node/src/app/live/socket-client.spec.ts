/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { container } from 'tsyringe';
import { describe, beforeEach, it, expect, Mocked, vi } from 'vitest';
import { WebSocket } from 'ws';
import { SocketClient } from './socket-client.js';
import { createSpyObj } from '../../test/mocks.js';
import { WebSocketData } from 'aas-core';
import { AAS_INDEX, AASIndex } from '../index/aas-index.js';
import { EndpointClientFactory } from '../client/endpoint-client-factory.js';

describe('SocketClient', () => {
    let client: SocketClient;
    let ws: Mocked<WebSocket>;
    let index: Mocked<AASIndex>;
    let clientFactory: Mocked<EndpointClientFactory>;

    beforeEach(() => {
        index = createSpyObj<AASIndex>([]);
        clientFactory = createSpyObj<EndpointClientFactory>([]);

        container.clearInstances();
        container.register(AAS_INDEX, { useValue: index });
        container.register(EndpointClientFactory, { useValue: clientFactory });

        ws = createSpyObj<WebSocket>(['on', 'off', 'send', 'close']);
        client = new SocketClient(ws);
    });

    it('should be created', () => {
        expect(client).toBeTruthy();
    });

    it('should send messages via WebSocket', () => {
        const message: WebSocketData = {
            type: 'test',
            data: 'Hello world.',
        };

        client.send(message);
        expect(ws.send).toHaveBeenCalledWith(JSON.stringify(message));
    });

    it('should close the WebSocket connection', () => {
        client.close();
        expect(ws.close).toHaveBeenCalled();
    });
});
