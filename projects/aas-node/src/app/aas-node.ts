/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import os from 'os';
import path from 'path';
import { container, instanceCachingFactory } from 'tsyringe';
import cluster from 'cluster';
import { LogClient, LOGGER, SqliteClientProvider, SqliteHostProvider } from 'aas-package';
import { Variable } from './variable.js';
import { IDENTITY_PROVIDER } from './auth/identity-provider-client.js';
import { COOKIE_STORE } from './cookie-storage/cookie-store.js';
import { SESSION_STORE } from './session/session-store.js';
import { USER_RIGHTS_STORE } from './auth/user-rights-store.js';
import { USER_STORE } from './auth/user-store.js';
import { AAS_INDEX } from './index/aas-index.js';
import { Server } from './server.js';
import { MongoDBUserStore } from './auth/mongo-db-user-store.js';
import { SqliteUserStore } from './auth/sqlite-user-store.js';
import { MongoDBUserRightsStore } from './auth/mongo-db-user-rights-store.js';
import { SqliteUserRightsStore } from './auth/sqlite-user-rights-store.js';
import { MongoDbSessionStore } from './session/mongo-db-session-store.js';
import { SqliteSessionStore } from './session/sqlite-session-store.js';
import { OidcClient } from './auth/oidc-client.js';
import { IdentityProvider } from './auth/identity-provider.js';
import { MongoDBCookieStore } from './cookie-storage/mongo-db-cookie-store.js';
import { SqliteCookieStore } from './cookie-storage/sqlite-cookie-store.js';
import { MdbIndex } from './index/mdb-index.js';
import { SqliteIndex } from './index/sqlite-index.js';
import { SCAN_HOST, startScanHost } from './scan/scan-host.js';
import { SCAN_CLIENT, ScanClient } from './scan/scan-client.js';

function getSqliteDatabaseFiles(variable: Variable): string[] {
    return [
        ...new Set(
            [
                variable.AAS_INDEX,
                variable.COOKIE_STORE,
                variable.SESSION_STORE,
                variable.USER_STORE,
                variable.USER_RIGHTS_STORE,
            ]
                .filter(value => !value.startsWith('mongodb:'))
                .map(value =>
                    value === ':memory:'
                        ? value
                        : path.isAbsolute(value)
                          ? value
                          : path.join(variable.CONTENT_ROOT, value),
                ),
        ),
    ];
}

process.on('SIGTERM', () => {
    Promise.resolve(container.dispose())
        .then(() => {
            console.log('Container disposed.');
        })
        .catch(error => {
            console.error(`Failed to dispose container: ${error?.message}`);
        });
});

process.on('SIGINT', () => {
    Promise.resolve(container.dispose())
        .then(() => {
            console.log('Container disposed.');
        })
        .catch(error => {
            console.error(`Failed to dispose container: ${error?.message}`);
        });
});

if (cluster.isPrimary) {
    container.register(LOGGER, { useValue: new LogClient('aas-node-log', true) });
    container.registerSingleton(SqliteHostProvider);
    const host = await startScanHost();
    container.register(SCAN_HOST, { useValue: host });

    const logger = container.resolve(LOGGER);
    const variable = container.resolve(Variable);
    const hostProvider = container.resolve(SqliteHostProvider);

    const dbFiles = getSqliteDatabaseFiles(variable);
    if (dbFiles.length > 0) {
        await Promise.all(dbFiles.map(value => hostProvider.getHost(value)));
    }

    const numWorkers = Math.max(2, os.cpus().length - 2 - dbFiles.length);
    logger.info(`Master process PID: ${process.pid}, forking ${numWorkers} workers...`);
    for (let i = 0; i < numWorkers; i++) {
        cluster.fork();
    }

    cluster.on('exit', (worker, code, signal) => {
        logger.warning(`Worker ${worker.process.pid} died, code: ${code}, signal: ${signal}. Forking a new worker...`);
        cluster.fork();
    });
} else {
    container.register(LOGGER, { useValue: new LogClient('aas-node-log') });
    container.registerSingleton(SqliteClientProvider);
    container.register(IDENTITY_PROVIDER, {
        useFactory: instanceCachingFactory(c => {
            const value = c.resolve(Variable).IDENTITY_PROVIDER;
            if (value.startsWith('https:') || value.startsWith('http:')) {
                return c.resolve(OidcClient);
            }

            return c.resolve(IdentityProvider);
        }),
    });

    container.register(COOKIE_STORE, {
        useFactory: instanceCachingFactory(c => {
            const value = c.resolve(Variable).COOKIE_STORE;
            if (value.startsWith('mongodb:')) {
                return c.resolve(MongoDBCookieStore);
            }

            return c.resolve(SqliteCookieStore);
        }),
    });

    container.register(SESSION_STORE, {
        useFactory: instanceCachingFactory(c => {
            const url = c.resolve(Variable).SESSION_STORE;
            if (url?.startsWith('mongodb:')) {
                return c.resolve(MongoDbSessionStore);
            }

            return c.resolve(SqliteSessionStore);
        }),
    });

    container.register(USER_RIGHTS_STORE, {
        useFactory: instanceCachingFactory(c => {
            const variable = c.resolve(Variable);
            if (variable.USER_RIGHTS_STORE.startsWith('mongodb:')) {
                return c.resolve(MongoDBUserRightsStore);
            }

            return c.resolve(SqliteUserRightsStore);
        }),
    });

    container.register(USER_STORE, {
        useFactory: instanceCachingFactory(c => {
            const variable = c.resolve(Variable);
            if (variable.USER_STORE.startsWith('mongodb:')) {
                return c.resolve(MongoDBUserStore);
            }

            return c.resolve(SqliteUserStore);
        }),
    });

    container.register(AAS_INDEX, {
        useFactory: instanceCachingFactory(c => {
            const url = c.resolve(Variable).AAS_INDEX.toLocaleLowerCase();
            if (url.startsWith('mysql:')) {
                return c.resolve(MdbIndex);
            }

            return c.resolve(SqliteIndex);
        }),
    });

    const scanClient = await ScanClient.connect();
    container.register(SCAN_CLIENT, { useValue: scanClient });

    container.resolve(Server);
}
