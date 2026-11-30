/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import session from 'express-session';
import { container, singleton } from 'tsyringe';
import { createEndpoint, LOGGER, SqliteClient } from 'aas-package';

import { SqliteConnectionProvider } from '../sqlite-connection-provider.js';
import { isToJson, SessionStore } from './session-store.js';

const initDatabase = `
CREATE TABLE IF NOT EXISTS sessionData (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    session TEXT NOT NULL,
    lastAccessAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lastAccessAt ON sessionData(lastAccessAt);
`;

const getCountSql = 'SELECT COUNT(*) as count FROM sessionData';
const getSessionsSql = 'SELECT id, session FROM sessionData';
const deleteSessionSql = 'DELETE FROM sessionData WHERE id = ?';
const getSessionSql = 'SELECT session FROM sessionData WHERE id = ?';
const updateSessionSql = 'UPDATE sessionData SET user_id = ?, session = ?, lastAccessAt = ? WHERE id = ?';
const setSessionSql =
    'INSERT INTO sessionData (id, user_id, session, lastAccessAt) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO ' +
    'UPDATE SET user_id=?, session=?, lastAccessAt=?';

/**
 * A custom session store implementation that uses SQLite as the backend for storing session data.
 * This class extends the `SessionStore` class and provides methods for managing session data in a SQLite database.
 */
@singleton()
export class SqliteSessionStore extends SessionStore {
    private readonly logger = container.resolve(LOGGER);
    private readonly connectionProvider = container.resolve(SqliteConnectionProvider);
    private readonly db: Promise<SqliteClient>;

    public constructor() {
        super();

        this.db = this.connectionProvider
            .getClient(this.variable.SESSION_STORE, createEndpoint('aasportal-users'))
            .then(async client => {
                await client.exec(initDatabase);
                this.logger.info(`Using SQLite session store "${this.variable.SESSION_STORE}"`);
                return client;
            });
        void this.db.catch(error => this.logger.error(`Failed to initialize SQLite session store: ${error}`));
    }

    public override get(
        sessionId: string,
        callback: (err: unknown, session?: session.SessionData | null) => void,
    ): void {
        this.getSessionData(sessionId).then(sessionData => callback(null, sessionData ?? null), callback);
    }

    public override set(sessionId: string, session: session.SessionData, callback?: (err?: unknown) => void): void {
        this.setSessionData(sessionId, session).then(
            () => callback?.(),
            error => this.reportError(error, callback),
        );
    }

    public override destroy(sessionId: string, callback?: (err?: unknown) => void): void {
        this.deleteSessionData(sessionId).then(
            () => callback?.(),
            error => this.reportError(error, callback),
        );
    }

    public override touch(sessionId: string, session: session.SessionData, callback?: (err?: unknown) => void): void {
        this.touchSessionData(sessionId, session).then(
            () => callback?.(),
            error => this.reportError(error, callback),
        );
    }

    public override clear(callback?: (err?: unknown) => void): void {
        this.db
            .then(db => db.run('DELETE FROM sessionData'))
            .then(
                () => callback?.(),
                error => this.reportError(error, callback),
            );
    }

    public override length(callback: (err: unknown, length?: number) => void): void {
        this.db
            .then(async db => {
                const result = await db.get<{ count: number }>(getCountSql);
                if (!result) {
                    throw new Error('Failed to retrieve SQLite session count');
                }

                return result.count;
            })
            .then(count => callback(null, count), callback);
    }

    public override all(
        callback: (err: unknown, obj?: session.SessionData[] | { [sid: string]: session.SessionData } | null) => void,
    ): void {
        this.db
            .then(async db => {
                const rows = await db.all<{ id: string; session: string }>(getSessionsSql);
                const sessions: { [sid: string]: session.SessionData } = {};
                for (const row of rows) {
                    sessions[row.id] = JSON.parse(row.session);
                }

                return sessions;
            })
            .then(sessions => callback(null, sessions), callback);
    }

    private reportError(error: unknown, callback?: (err?: unknown) => void): void {
        if (callback) {
            callback(error);
        } else {
            this.logger.error(`SQLite session store operation failed: ${error}`);
        }
    }

    private async deleteSessionData(id: string): Promise<void> {
        const db = await this.db;
        await db.run(deleteSessionSql, [id]);
    }

    private async getSessionData(id: string): Promise<session.SessionData | undefined> {
        const db = await this.db;
        const row = await db.get<{ session: string }>(getSessionSql, [id]);
        return row ? JSON.parse(row.session) : undefined;
    }

    private async setSessionData(id: string, data: session.SessionData): Promise<void> {
        const cookie = isToJson(data.cookie) ? data.cookie.toJSON(data.cookie) : data.cookie;
        const ttl = this.getTTL(data);
        if (ttl <= 0) {
            await this.deleteSessionData(id);
            return;
        }

        const now = new Date().toISOString();
        const sessionJson = JSON.stringify({ ...data, cookie });
        const userId = data.user_id ?? null;
        const db = await this.db;
        await db.run(setSessionSql, [id, userId, sessionJson, now, userId, sessionJson, now]);
    }

    private async touchSessionData(id: string, data: session.SessionData): Promise<void> {
        const cookie = isToJson(data.cookie) ? data.cookie.toJSON(data.cookie) : data.cookie;
        const now = new Date().toISOString();
        const sessionJson = JSON.stringify({ ...data, cookie });
        const userId = data.user_id ?? null;
        const db = await this.db;
        await db.run(updateSessionSql, [userId, sessionJson, now, id]);
    }
}
