/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { Disposable } from 'tsyringe';
import { SqliteHost, startSqliteHost } from './sqlite-host';
import { createEndpoint } from '../utilities';

export class SqliteHostProvider implements Disposable {
    private readonly hosts = new Map<string, SqliteHost>();

    public async getHost(file: string): Promise<SqliteHost> {
        const endpoint = createEndpoint(file);
        try {
            let host = this.hosts.get(endpoint);
            if (!host) {
                host = await startSqliteHost(file, endpoint);
                this.hosts.set(endpoint, host);
            }

            return host;
        } catch (error) {
            this.hosts.delete(endpoint);
            throw error;
        }
    }

    public async dispose(): Promise<void> {
        await Promise.all([...this.hosts.values()].map(host => host.stop()));
        this.hosts.clear();
    }
}
