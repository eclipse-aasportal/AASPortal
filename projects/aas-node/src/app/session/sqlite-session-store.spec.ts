/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { beforeEach, afterEach, describe, it, expect, vi, Mock, Mocked } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { LOGGER, Logger, SqliteClient } from 'aas-package';
import { container } from 'tsyringe';
import { SessionData } from 'express-session';

import { SqliteSessionStore } from './sqlite-session-store.js';
import { SqliteConnectionProvider } from '../sqlite-connection-provider.js';
import { Variable } from '../variable.js';
import { createSpyObj } from '../../test/mocks.js';
import { UserRole } from 'aas-core';

describe('SqliteSessionStore', () => {
    let store: SqliteSessionStore;
    let logger: Mocked<Logger>;
    let connectionProvider: Mocked<SqliteConnectionProvider>;
    let variable: Mocked<Variable>;
    let db: DatabaseSync;
    let client: Mocked<SqliteClient>;

    beforeEach(async () => {
        logger = createSpyObj<Logger>(['info', 'warning', 'error']);
        connectionProvider = createSpyObj<SqliteConnectionProvider>(['getClient']);
        variable = createSpyObj<Variable>([], { SESSION_TTL: 86400, SESSION_STORE: ':memory:' });

        db = new DatabaseSync(':memory:');
        client = createSpyObj<SqliteClient>(['exec', 'get', 'all', 'run']);
        client.exec.mockImplementation(async sql => {
            db.exec(sql);
            return null;
        });
        client.get.mockImplementation(
            async (sql, params = []) =>
                db.prepare(sql).get(...params.map(param => (typeof param === 'boolean' ? Number(param) : param))) ??
                null,
        );
        client.all.mockImplementation(async (sql, params = []) =>
            db.prepare(sql).all(...params.map(param => (typeof param === 'boolean' ? Number(param) : param))),
        );
        client.run.mockImplementation(async (sql, params = []) => {
            const result = db
                .prepare(sql)
                .run(...params.map(param => (typeof param === 'boolean' ? Number(param) : param)));
            return { changes: Number(result.changes), lastInsertRowid: String(result.lastInsertRowid) };
        });
        connectionProvider.getClient.mockResolvedValue(client);

        container.clearInstances();
        container.registerInstance(LOGGER, logger);
        container.registerInstance(SqliteConnectionProvider, connectionProvider);
        container.registerInstance(Variable, variable);
        container.registerSingleton(SqliteSessionStore);
        store = container.resolve(SqliteSessionStore);
        await new Promise<void>((resolve, reject) => {
            store.length(error => (error ? reject(error) : resolve()));
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetAllMocks();
        vi.clearAllMocks();
        db.close();
    });

    function createSessionData(overrides: Partial<SessionData> = {}): SessionData {
        return {
            cookie: {
                originalMaxAge: 1000,
                expires: new Date(Date.now() + 60_000),
                secure: false,
                httpOnly: true,
                domain: 'example.com',
            },
            user_id: 'user-id',
            name: 'John Doe',
            role: UserRole.user,
            state: 'state',
            code_verifier: 'code-verifier',
            endpoints: [],
            access_token: 'access-token',
            refresh_token: 'refresh-token',
            expires_at: 1234567890,
            ...overrides,
        };
    }

    function setSession(sessionId: string, sessionData: SessionData): Promise<void> {
        return new Promise((resolve, reject) => {
            store.set(sessionId, sessionData, error => (error ? reject(error) : resolve()));
        });
    }

    function getSession(sessionId: string): Promise<SessionData | null | undefined> {
        return new Promise((resolve, reject) => {
            store.get(sessionId, (error, sessionData) => (error ? reject(error) : resolve(sessionData)));
        });
    }

    function asStoredSessionData(sessionData: SessionData): SessionData {
        return {
            ...sessionData,
            cookie: {
                ...sessionData.cookie,
                expires: sessionData.cookie.expires?.toISOString(),
            },
        } as unknown as SessionData;
    }

    it('should create', () => {
        expect(store).toBeInstanceOf(SqliteSessionStore);
        expect(logger.info).toHaveBeenCalledWith('Using SQLite session store ":memory:"');
    });

    it('should create and retrieve session data', async () => {
        const sessionData = createSessionData();

        await setSession('session-id', sessionData);

        expect(await getSession('session-id')).toEqual(asStoredSessionData(sessionData));
    });

    it('should return null when session data is not found', async () => {
        expect(await getSession('missing-session')).toBeNull();
    });

    it('should update existing session data', async () => {
        await setSession('session-id', createSessionData({ state: 'old-state' }));
        const updatedSession = createSessionData({ state: 'new-state', user_id: 'new-user-id' });

        await setSession('session-id', updatedSession);

        expect(await getSession('session-id')).toEqual(asStoredSessionData(updatedSession));
        expect(db.prepare('SELECT COUNT(*) AS count FROM sessionData').get()).toEqual({ count: 1 });
    });

    it('should serialize cookie objects with toJSON', async () => {
        const sessionData = createSessionData({
            cookie: {
                toJSON: vi.fn().mockReturnValue({ secure: true, httpOnly: false }),
            } as unknown as SessionData['cookie'],
        });

        await setSession('session-id', sessionData);

        expect((sessionData.cookie as unknown as { toJSON: Mock }).toJSON).toHaveBeenCalledWith(sessionData.cookie);
        expect(await getSession('session-id')).toEqual({
            ...sessionData,
            cookie: { secure: true, httpOnly: false },
        });
    });

    it('should remove session data whose TTL has expired', async () => {
        await setSession('session-id', createSessionData());
        const sessionData = createSessionData();
        sessionData.cookie.expires = new Date(Date.now() - 1);
        await setSession('session-id', sessionData);

        expect(await getSession('session-id')).toBeNull();
    });

    it('should update session data when touched', async () => {
        await setSession('session-id', createSessionData({ state: 'old-state' }));
        const sessionData = createSessionData({ state: 'touched-state' });

        await new Promise<void>((resolve, reject) => {
            store.touch('session-id', sessionData, error => (error ? reject(error) : resolve()));
        });

        expect(await getSession('session-id')).toEqual(asStoredSessionData(sessionData));
    });

    it('should destroy session data', async () => {
        await setSession('session-id', createSessionData());

        await new Promise<void>((resolve, reject) => {
            store.destroy('session-id', error => (error ? reject(error) : resolve()));
        });

        expect(await getSession('session-id')).toBeNull();
    });

    it('should report the number of stored sessions', async () => {
        await setSession('session-id-1', createSessionData());
        await setSession('session-id-2', createSessionData());

        const length = await new Promise<number>((resolve, reject) => {
            store.length((error, value) => (error ? reject(error) : resolve(value ?? 0)));
        });

        expect(length).toBe(2);
    });

    it('should return all stored sessions', async () => {
        const sessionData1 = createSessionData({ state: 'state-1' });
        const sessionData2 = createSessionData({ state: 'state-2' });
        await setSession('session-id-1', sessionData1);
        await setSession('session-id-2', sessionData2);

        const sessions = await new Promise<unknown>((resolve, reject) => {
            store.all((error, value) => (error ? reject(error) : resolve(value)));
        });

        expect(sessions).toEqual({
            'session-id-1': asStoredSessionData(sessionData1),
            'session-id-2': asStoredSessionData(sessionData2),
        });
    });

    it('should clear all session data', async () => {
        await setSession('session-id-1', createSessionData());
        await setSession('session-id-2', createSessionData());

        await new Promise<void>((resolve, reject) => {
            store.clear(error => (error ? reject(error) : resolve()));
        });

        const length = await new Promise<number>((resolve, reject) => {
            store.length((error, value) => (error ? reject(error) : resolve(value ?? 0)));
        });
        expect(length).toBe(0);
    });

    it.each([
        ['get', 'get'],
        ['set', 'run'],
        ['destroy', 'run'],
        ['touch', 'run'],
        ['clear', 'run'],
        ['length', 'get'],
        ['all', 'all'],
    ] as const)('should forward errors from %s to its callback', async (method, clientMethod) => {
        const error = new Error('failed');
        client[clientMethod].mockRejectedValueOnce(error);
        const received = await new Promise<unknown>(resolve => {
            switch (method) {
                case 'get':
                    store.get('session-id', resolve);
                    break;
                case 'set':
                    store.set('session-id', createSessionData(), resolve);
                    break;
                case 'destroy':
                    store.destroy('session-id', resolve);
                    break;
                case 'touch':
                    store.touch('session-id', createSessionData(), resolve);
                    break;
                case 'clear':
                    store.clear(resolve);
                    break;
                case 'length':
                    store.length(resolve);
                    break;
                case 'all':
                    store.all(resolve);
                    break;
            }
        });

        expect(received).toBe(error);
    });

    it('waits for database initialization before executing operations', async () => {
        let finishInitialization: () => void = () => {
            throw new Error('Initialization did not start');
        };
        client.exec.mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    finishInitialization = (): void => resolve(null);
                }),
        );
        const initializingStore = new SqliteSessionStore();
        await vi.waitFor(() => expect(client.exec).toHaveBeenCalledTimes(2));
        client.run.mockClear();
        const operation = new Promise<void>((resolve, reject) => {
            initializingStore.set('session-id', createSessionData(), error => (error ? reject(error) : resolve()));
        });
        await Promise.resolve();
        expect(client.run).not.toHaveBeenCalled();
        finishInitialization();
        await operation;
        expect(await getSession('session-id')).not.toBeNull();
    });

    it('logs errors when no callback is supplied', async () => {
        client.run.mockRejectedValueOnce(new Error('failed'));
        store.destroy('session-id');
        await vi.waitFor(() =>
            expect(logger.error).toHaveBeenCalledWith('SQLite session store operation failed: Error: failed'),
        );
    });

    it('reports initialization failures to operations', async () => {
        const error = new Error('initialization failed');
        client.exec.mockRejectedValueOnce(error);
        const failingStore = new SqliteSessionStore();
        const received = await new Promise<unknown>(resolve => failingStore.get('session-id', resolve));
        expect(received).toBe(error);
        expect(logger.error).toHaveBeenCalledWith(
            'Failed to initialize SQLite session store: Error: initialization failed',
        );
    });

    it('reports an invalid count result', async () => {
        client.get.mockResolvedValueOnce(null);
        const error = await new Promise<unknown>(resolve => store.length(resolve));
        expect(error).toEqual(new Error('Failed to retrieve SQLite session count'));
    });

    it('forwards errors when stored session JSON is invalid', async () => {
        db.prepare('INSERT INTO sessionData (id, session, lastAccessAt) VALUES (?, ?, ?)').run('bad', '{', '');
        await expect(getSession('bad')).rejects.toBeInstanceOf(SyntaxError);
        const error = await new Promise<unknown>(resolve => store.all(resolve));
        expect(error).toBeInstanceOf(SyntaxError);
    });
});
