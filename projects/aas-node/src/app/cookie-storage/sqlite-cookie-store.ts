/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { singleton, container } from 'tsyringe';
import { createEndpoint, LOGGER, SqliteClient } from 'aas-package';

import { CookieStore } from './cookie-store.js';
import { SqliteConnectionProvider } from '../sqlite-connection-provider.js';
import { Variable } from '../variable.js';

const initDatabase = `
CREATE TABLE IF NOT EXISTS cookies (
	user_id TEXT NOT NULL,
	name TEXT NOT NULL,
	data TEXT NOT NULL,
	PRIMARY KEY (user_id, name)
);
`;

const getCookieSql = 'SELECT data FROM cookies WHERE user_id = ? AND name = ?';
const deleteCookieSql = 'DELETE FROM cookies WHERE user_id = ? AND name = ?';
const setCookieSql =
    'INSERT INTO cookies (user_id, name, data) VALUES (?, ?, ?) ON CONFLICT(user_id, name) DO UPDATE SET data = excluded.data';

/** A cookie storage implementation backed by native Node.js SQLite. */
@singleton()
export class SqliteCookieStore extends CookieStore {
    private readonly connectionProvider = container.resolve(SqliteConnectionProvider);
    private readonly logger = container.resolve(LOGGER);
    private readonly variable = container.resolve(Variable);
    private readonly db: Promise<SqliteClient>;

    public constructor() {
        super();

        this.db = this.connectionProvider
            .getClient(this.variable.COOKIE_STORE, createEndpoint('aasportal-users'))
            .then(async db => {
                await db.exec(initDatabase);
                this.logger.info(`Using SQLite cookie store "${this.variable.COOKIE_STORE}".`);
                return db;
            })
            .catch(err => {
                this.logger.error(`Failed to initialize SQLite cookie store: ${err}`);
                throw err;
            });
    }

    public override async deleteCookie(userId: string, name: string): Promise<void> {
        const db = await this.db;
        await db.run(deleteCookieSql, [userId, name]);
    }

    protected override async getCookieData(userId: string, name: string): Promise<string | undefined> {
        const db = await this.db;
        const value = await db.get(getCookieSql, [userId, name]);
        return value ? String(value.data) : undefined;
    }

    protected override async setCookieData(userId: string, name: string, data: string): Promise<void> {
        const db = await this.db;
        await db.run(setCookieSql, [userId, name, data]);
    }
}
