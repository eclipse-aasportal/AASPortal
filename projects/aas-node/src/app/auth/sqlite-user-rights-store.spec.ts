/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { container } from 'tsyringe';

import { SqliteUserRightsStore } from './sqlite-user-rights-store.js';
import { SqliteConnectionProvider } from '../sqlite-connection-provider.js';
import { Variable } from '../variable.js';
import { createSpyObj } from '../../test/mocks.js';
import { Logger, LOGGER, SqliteClient } from 'aas-package';
import { UserRole } from 'aas-core';

describe('SqliteUserRightsStore', () => {
    let store: SqliteUserRightsStore;
    let db: DatabaseSync;

    beforeEach(() => {
        db = new DatabaseSync(':memory:');
        const client = createSpyObj<SqliteClient>(['exec', 'get', 'run', 'close']);
        client.exec.mockImplementation(async sql => {
            db.exec(sql);
            return null;
        });

        client.get.mockImplementation(async (sql, params = []) =>
            db.prepare(sql).get(...params.map(param => (typeof param === 'boolean' ? Number(param) : param))),
        );
        client.run.mockImplementation(async (sql, params = []) => {
            const result = db
                .prepare(sql)
                .run(...params.map(param => (typeof param === 'boolean' ? Number(param) : param)));
            return {
                changes: Number(result.changes),
                lastInsertRowid: String(result.lastInsertRowid),
            };
        });

        const connectionProvider = createSpyObj<SqliteConnectionProvider>(['getClient']);
        connectionProvider.getClient.mockResolvedValue(client);

        container.clearInstances();
        container.registerInstance(LOGGER, createSpyObj<Logger>(['error', 'warning', 'info']));
        container.registerInstance(
            Variable,
            createSpyObj<Variable>([], {
                USER_RIGHTS_STORE: ':memory:',
                CONTENT_ROOT: '',
                DEFAULT_ADMIN: 'admin@example.com',
            }),
        );
        container.registerInstance(SqliteConnectionProvider, connectionProvider);
        container.registerSingleton(SqliteUserRightsStore);

        store = container.resolve(SqliteUserRightsStore);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        db.close();
    });

    it('should setup the default admin if not present', async () => {
        expect(await store.getRole('admin@example.com')).toBe(UserRole.admin);
    });

    it('should return default rights for an unknown user', async () => {
        await expect(store.getRole('missing@example.com')).resolves.toBe(UserRole.user);
        await expect(store.getEndpoints('missing@example.com')).resolves.toEqual([]);
    });

    it('should add, retrieve, update, and delete user rights', async () => {
        await store.add('user-1', { role: UserRole.user, endpoints: [] });
        expect(await store.getRole('user-1')).toBe(UserRole.user);

        await store.update('user-1', { role: UserRole.admin });
        expect(await store.getRole('user-1')).toBe(UserRole.admin);

        await store.delete('user-1');
        expect(await store.getRole('user-1')).toBe(UserRole.user);
    });

    it('rejects role updates when no rights record exists', async () => {
        await expect(store.update('missing@example.com', { role: UserRole.admin })).rejects.toMatchObject({
            message: 'Error.USER_RIGHTS_NOT_FOUND',
            statusCode: 404,
        });
    });

    it('should add, retrieve, update user specific AAS Endpoint authentication', async () => {
        await store.add('user-1', { role: UserRole.user, endpoints: [] });
        expect(await store.getRole('user-1')).toBe(UserRole.user);

        await store.update('user-1', { endpoints: [{ name: 'Endpoint 1', headers: { header: 'value' } }] });
        expect(await store.getEndpoints('user-1')).toEqual([{ name: 'Endpoint 1', headers: { header: 'value' } }]);
    });

    it('should preserve an unset user role', async () => {
        await store.add('user-1', {
            role: UserRole.user,
            endpoints: [{ name: 'Endpoint 1', headers: { header: 'value' } }],
        });
        await store.update('user-1', {});

        expect(await store.getRole('user-1')).toBe(UserRole.user);
        expect(await store.getEndpoints('user-1')).toEqual([{ name: 'Endpoint 1', headers: { header: 'value' } }]);
    });
});
