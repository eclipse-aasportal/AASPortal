/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { singleton, Disposable, container } from 'tsyringe';
import { WebSocket } from 'ws';
import { AASEndpointAuth, IndexChangeMessage, LiveData, noop, WebSocketData } from 'aas-core';
import { SocketSubscription } from './live/socket-subscription.js';
import { EndpointClientFactory } from './client/endpoint-client-factory.js';
import { AAS_INDEX } from './index/aas-index.js';

const DELAY_MS = 1000;

@singleton()
export class WsService implements Disposable {
    private readonly index = container.resolve(AAS_INDEX);
    private readonly clientFactory = container.resolve(EndpointClientFactory);
    private readonly clients = new Map<WebSocket, AASEndpointAuth[]>();
    private readonly subscriptions = new Map<WebSocket, SocketSubscription>();
    private messages: IndexChangeMessage[] = [];
    private handle?: NodeJS.Timeout;

    public constructor() {
        this.handle = setInterval(() => {
            if (this.messages.length === 0) {
                return;
            }

            const messagesToSend = this.messages;
            this.messages = [];

            for (const client of this.clients.keys()) {
                client.send(
                    JSON.stringify({
                        type: 'IndexChangeMessage[]',
                        data: messagesToSend,
                    }),
                );
            }
        }, DELAY_MS);
    }

    public registerClient(ws: WebSocket, endpoints: AASEndpointAuth[]): void {
        this.clients.set(ws, endpoints);
        ws.on('message', data => {
            this.onMessage(ws, data);
        });

        ws.on('close', () => {
            this.onClose(ws);
        });
    }

    public broadcast(message: IndexChangeMessage): void {
        this.messages.push(message);
    }

    public dispose(): void {
        if (this.handle) {
            clearInterval(this.handle);
            this.handle = undefined;
        }
    }

    private async onMessage(ws: WebSocket, rawData: WebSocket.RawData): Promise<void> {
        try {
            const data = Buffer.isBuffer(rawData)
                ? rawData
                : rawData instanceof ArrayBuffer
                  ? Buffer.from(rawData)
                  : Buffer.concat(rawData);

            const message = JSON.parse(data.toString()) as WebSocketData;
            if (message.type === 'LiveData') {
                let subscription = this.subscriptions.get(ws);
                if (subscription) {
                    subscription.close();
                }

                const endpoints = this.clients.get(ws);
                if (!endpoints) {
                    throw new Error('Client endpoints not found');
                }

                const data = message.data as LiveData;
                const endpoint = await this.index.getEndpoint(data.endpoint);
                const client = this.clientFactory.create(
                    endpoint,
                    endpoints.find(e => e.name === data.endpoint)?.headers,
                );

                subscription = client.createSubscription(ws, data);
                await subscription.open();
                this.subscriptions.set(ws, subscription);
            }
        } catch (error) {
            noop(error);
        }
    }

    private onClose(ws: WebSocket): void {
        ws.removeAllListeners('message');
        ws.removeAllListeners('close');
        const subscription = this.subscriptions.get(ws);
        if (subscription) {
            this.subscriptions.delete(ws);
            subscription.close();
        }

        this.clients.delete(ws);
    }
}
