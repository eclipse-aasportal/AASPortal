/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton, Disposable } from 'tsyringe';
import { WebSocket, WebSocketServer } from 'ws';
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { IndexChangeMessage } from 'aas-core';
import { LOGGER } from 'aas-package';

import { App } from './app.js';
import { Variable } from './variable.js';
import { SocketClient } from './live/socket-client.js';

const DELAY_MS = 1000;

@singleton()
export class WSServer implements Disposable {
    private readonly app = container.resolve(App);
    private readonly variable = container.resolve(Variable);
    private readonly logger = container.resolve(LOGGER);
    private readonly wss: WebSocketServer;
    private readonly clients: Set<SocketClient> = new Set<SocketClient>();
    private readonly server: http.Server | https.Server;
    private messages: IndexChangeMessage[] = [];
    private handle?: NodeJS.Timeout;
    private closePromise?: Promise<void>;

    public constructor() {
        if (this.variable.HTTPS_KEY_FILE && this.variable.HTTPS_CERT_FILE) {
            this.server = https.createServer({
                key: fs.readFileSync(this.variable.HTTPS_KEY_FILE),
                cert: fs.readFileSync(this.variable.HTTPS_CERT_FILE),
            });
        } else if (this.variable.HTTPS_PFX_FILE) {
            this.server = https.createServer({
                pfx: fs.readFileSync(this.variable.HTTPS_PFX_FILE),
                passphrase: this.variable.HTTPS_PFX_PASSWORD,
            });
        } else {
            this.server = http.createServer();
        }

        this.wss = new WebSocketServer({ server: this.server });
        this.server.on('request', this.app.app);

        this.wss.on('connection', this.onConnection);
        this.wss.on('close', this.onClose);
        this.wss.on('error', this.onError);

        process.on('SIGTERM', () => {
            this.logger.info('Shutting down AASNode');
            void this.close()
                .then(() => {
                    this.logger.info('HTTP server closed.');
                    process.exit(0);
                })
                .catch(error => {
                    this.logger.error(`Failed to shut down AASNode: ${error?.message}`);
                    process.exit(1);
                });
        });

        this.server.listen(this.variable.AAS_NODE_PORT, () => {
            const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'package.json');
            let version = 'N/A';
            fs.promises
                .readFile(file, 'utf-8')
                .then(data => {
                    const packageJson = JSON.parse(data);
                    version = packageJson.version ?? version;
                })
                .catch(error => {
                    this.logger.error(`Failed to read package.json: ${error?.message}`);
                })
                .finally(() => {
                    this.logger.info(`AASNode v${version} listening on ${this.variable.AAS_NODE_PORT}`);
                });
        });

        this.handle = setInterval(() => {
            if (this.messages.length === 0) {
                return;
            }

            const messagesToSend = this.messages;
            this.messages = [];

            this.clients.forEach(client =>
                client.send({
                    type: 'IndexChangeMessage[]',
                    data: messagesToSend,
                }),
            );
        }, DELAY_MS);
    }

    public broadcast(message: IndexChangeMessage): void {
        this.messages.push(message);
    }

    public close(): Promise<void> {
        if (this.closePromise) {
            return this.closePromise;
        }

        this.dispose();
        this.clients.forEach(client => client.close());

        const webSocketServerClosed = new Promise<void>((resolve, reject) => {
            this.wss.close(error => {
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            });
        });

        const httpServerClosed = new Promise<void>((resolve, reject) => {
            this.server.close(error => {
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            });
        });

        this.closePromise = Promise.all([webSocketServerClosed, httpServerClosed]).then(() => undefined);
        return this.closePromise;
    }

    public dispose(): void {
        if (this.handle) {
            clearInterval(this.handle);
            this.handle = undefined;
        }
    }

    private onConnection = (ws: WebSocket): void => {
        const client = new SocketClient(ws);
        client.on('close', this.onClientClose);
        client.on('error', this.onClientError);
        this.clients.add(client);
    };

    private onClose = (): void => {
        this.wss.clients.forEach(ws => ws.close());
        this.wss.off('connection', this.onConnection);
        this.wss.off('close', this.onClose);
        this.wss.off('error', this.onError);
    };

    private onError = (error: Error): void => {
        this.logger.error(`WebSocket server error: ${error?.message}`);
    };

    private onClientClose = (client: SocketClient): void => {
        client.off('close', this.onClientClose);
        client.off('error', this.onClientError);
        this.clients.delete(client);
    };

    private onClientError = (client: SocketClient, error: Error): void => {
        client.off('close', this.onClientClose);
        client.off('error', this.onClientError);
        this.clients.delete(client);
        this.logger.error(`WebSocket client error: ${error?.message}`);
    };
}
