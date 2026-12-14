/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { singleton, Disposable } from 'tsyringe';
import express from 'express';
import { Stats } from 'aas-core';

@singleton()
export class EventService implements Disposable {
    private readonly clients = new Set<express.Response>();
    private message?: Stats;
    private readonly interval = setInterval(() => this.send(), 2000);

    public registerClient(client: express.Response): void {
        this.clients.add(client);
    }

    public unregisterClient(client: express.Response): void {
        this.clients.delete(client);
        client.end();
    }

    public broadcast(message: Stats): void {
        this.message = message;
    }

    public emit(client: express.Response, message: Stats): void {
        client.write(`data: ${JSON.stringify(message)}\n\n`);
        client.flush();
    }

    public dispose(): void {
        clearInterval(this.interval);

        for (const client of this.clients) {
            client.end();
        }

        this.clients.clear();
    }

    private send(): void {
        if (!this.message) {
            return;
        }

        const message = this.message;
        this.message = undefined;

        for (const client of this.clients) {
            client.write(`data: ${JSON.stringify(message)}\n\n`);
            client.flush();
        }
    }
}
