/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container } from 'tsyringe';
import EventEmitter from 'events';
import WebSocket from 'ws';
import { LiveRequest, noop, WebSocketData } from 'aas-core';
import { SocketSubscription } from './socket-subscription.js';
import { AAS_INDEX } from '../index/aas-index.js';
import { EndpointClientFactory } from '../client/endpoint-client-factory.js';

export type SocketClientEventMap = {
    close: [client: SocketClient, code: number, reason: string];
    error: [client: SocketClient, error: Error];
};

export class SocketClient extends EventEmitter<SocketClientEventMap> {
    private readonly index = container.resolve(AAS_INDEX);
    private readonly clientFactory = container.resolve(EndpointClientFactory);
    private readonly ws: WebSocket;
    private subscription?: SocketSubscription;
    private closed = false;

    public constructor(ws: WebSocket) {
        super();

        this.ws = ws;
        this.ws.on('message', this.onMessage);
        this.ws.on('close', this.onClose);
        this.ws.on('error', this.onError);
    }

    public send(data: WebSocketData): void {
        if (this.closed) {
            return;
        }

        return this.ws.send(JSON.stringify(data));
    }

    public close(): void {
        if (this.closed) {
            return;
        }

        this.closed = true;
        this.ws.close();
    }

    private onMessage = async (rawData: WebSocket.RawData): Promise<void> => {
        if (this.closed) {
            return;
        }

        try {
            const data = Buffer.isBuffer(rawData)
                ? rawData
                : rawData instanceof ArrayBuffer
                  ? Buffer.from(rawData)
                  : Buffer.concat(rawData);

            const message = JSON.parse(data.toString()) as WebSocketData;
            if (message.type === 'LiveRequest') {
                const data = message.data as LiveRequest;

                const endpoint = await this.index.getEndpoint(data.endpoint);
                const document = await this.index.get(data.endpoint, 'AssetAdministrationShell', data.id);
                const client = this.clientFactory.create(endpoint);
                await client.open();
                const env = await client.getEnvironment(document.address);
                this.subscribe(client.createSubscription(this, data, env));
            }
        } catch (error) {
            noop(error);
        }
    };

    private subscribe(subscription: SocketSubscription): void {
        if (this.closed) {
            throw new Error('Cannot subscribe to a closed SocketClient.');
        }

        this.subscription?.close();
        subscription.open();
        this.subscription = subscription;
    }

    private onClose = (code: number, reason: Buffer): void => {
        this.closed = true;
        this.ws.off('message', this.onMessage);
        this.ws.off('close', this.onClose);
        this.ws.off('error', this.onError);
        this.subscription?.close();
        this.emit('close', this, code, reason.toString());
    };

    private onError = (error: Error): void => {
        this.ws.off('message', this.onMessage);
        this.ws.off('close', this.onClose);
        this.ws.off('error', this.onError);
        this.subscription?.close();
        this.emit('error', this, error);
    };
}
