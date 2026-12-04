/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { DatabaseSync } from 'node:sqlite';
import { container } from 'tsyringe';
import { afterEach, beforeEach, describe, expect, it, Mocked, vi } from 'vitest';
import { LOGGER, Logger, SqliteClient, SqliteClientProvider } from 'aas-package';

import { SqliteCookieStore } from './sqlite-cookie-store.js';
import { createSpyObj } from '../../test/mocks.js';
import { Variable } from '../variable.js';
import { COOKIE_STORE, CookieStore } from './cookie-store.js';

describe('SqliteCookieStore', () => {
    let store: CookieStore;
    let db: DatabaseSync;
    let logger: Mocked<Logger>;
    let connectionProvider: Mocked<SqliteClientProvider>;

    beforeEach(() => {
        db = new DatabaseSync(':memory:');
        const client = createSpyObj<SqliteClient>(['exec', 'get', 'run']);
        client.exec.mockImplementation(async sql => {
            db.exec(sql);
            return null;
        });
        client.get.mockImplementation(
            async (sql, params = []) =>
                db.prepare(sql).get(...params.map(param => (typeof param === 'boolean' ? Number(param) : param))) ??
                null,
        );
        client.run.mockImplementation(async (sql, params = []) => {
            const result = db
                .prepare(sql)
                .run(...params.map(param => (typeof param === 'boolean' ? Number(param) : param)));
            return { changes: Number(result.changes), lastInsertRowid: String(result.lastInsertRowid) };
        });

        logger = createSpyObj<Logger>(['info', 'warning', 'error']);
        connectionProvider = createSpyObj<SqliteClientProvider>(['getClient']);
        connectionProvider.getClient.mockResolvedValue(client);

        container.clearInstances();
        container.registerInstance(LOGGER, logger);
        container.registerInstance(
            Variable,
            createSpyObj<Variable>([], { COOKIE_STORE: ':memory:', CONTENT_ROOT: '' }),
        );
        container.registerInstance(SqliteClientProvider, connectionProvider);

        container.register(COOKIE_STORE, SqliteCookieStore);
        store = container.resolve(COOKIE_STORE);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        db.close();
    });

    it('should add, retrieve, update, and delete cookies', async () => {
        await store.setCookie('user-1', 'theme', 'light');
        expect(await store.getCookie('user-1', 'theme')).toBe('light');

        await store.setCookie('user-1', 'theme', 'dark');
        await store.setCookie('user-2', 'theme', 'light');
        expect(await store.getCookie('user-1', 'theme')).toBe('dark');
        expect(await store.getCookie('user-2', 'theme')).toBe('light');

        await expect(store.deleteCookie('user-1', 'theme')).resolves.toBeUndefined();
        await expect(store.deleteCookie('user-1', 'theme')).resolves.toBeUndefined();
        await expect(store.getCookie('user-1', 'theme')).resolves.toBeUndefined();
        expect(await store.getCookie('user-2', 'theme')).toBe('light');
    });

    it('should initialize the SQLite client for the configured cookie store', async () => {
        await expect(store.getCookie('user-1', 'theme')).resolves.toBeUndefined();

        expect(connectionProvider.getClient).toHaveBeenCalledExactlyOnceWith(':memory:');
        expect(logger.info).toHaveBeenCalledWith('Using SQLite cookie store ":memory:".');
    });

    it('should reject setting or retrieving the reserved endpoints cookie', async () => {
        await expect(store.setCookie('user-1', 'endpoints', 'data')).rejects.toMatchObject({ statusCode: 400 });
        await expect(store.getCookie('user-1', 'endpoints')).rejects.toMatchObject({ statusCode: 400 });
    });
});
