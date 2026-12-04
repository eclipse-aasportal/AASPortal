/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { Disposable } from 'tsyringe';
import { createEndpoint, SqliteClient } from 'aas-package';

export class SqliteClientProvider implements Disposable {
    private readonly clients = new Map<string, SqliteClient>();

    public async getClient(file: string): Promise<SqliteClient> {
        const endpoint = createEndpoint(file);
        try {
            let client = this.clients.get(file);
            if (!client) {
                client = await this.createClient(endpoint);
                this.clients.set(file, client);
            }

            return client;
        } catch (error) {
            this.clients.delete(file);
            throw error;
        }
    }

    public async dispose(): Promise<void> {
        for (const client of this.clients.values()) {
            client.close();
        }

        this.clients.clear();
    }

    private async createClient(endpoint: string): Promise<SqliteClient> {
        const client = await SqliteClient.connect(endpoint);
        await client.ping();
        return client;
    }
}
