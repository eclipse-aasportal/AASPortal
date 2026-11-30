/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container } from 'tsyringe';
import { createEndpoint, LOGGER, Logger, SqliteClient } from 'aas-package';

import { UserData, UserStore } from './user-store.js';
import { SqliteConnectionProvider } from '../sqlite-connection-provider.js';
import { Variable } from '../variable.js';

const initDatabase = `
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	password TEXT NOT NULL,
	created TEXT NOT NULL
);
`;
const getUserSql = 'SELECT id, name, password, created FROM users WHERE id = ?';
const insertUserSql = 'INSERT INTO users (id, name, password, created) VALUES (?, ?, ?, ?)';
const updateUserSql = 'UPDATE users SET name = ?, password = ? WHERE id = ?';
const deleteUserSql = 'DELETE FROM users WHERE id = ?';

export class SqliteUserStore extends UserStore {
    private readonly logger: Logger = container.resolve(LOGGER);
    private readonly connectionProvider = container.resolve(SqliteConnectionProvider);
    private readonly variable = container.resolve(Variable);
    private readonly db: Promise<SqliteClient>;

    public constructor() {
        super();

        this.db = this.connectionProvider
            .getClient(this.variable.USER_STORE, createEndpoint('aasportal-users'))
            .then(async db => {
                await db.exec(initDatabase);
                this.logger.info(`Using SQLite user store "${this.variable.USER_STORE}".`);
                return db;
            })
            .catch(err => {
                this.logger.error(`Failed to initialize SQLite user store: ${err}`);
                throw err;
            });
    }

    public override async get(userId: string): Promise<UserData | undefined> {
        const db = await this.db;
        const result = await db.get(getUserSql, [userId]);
        if (!result) {
            return undefined;
        }

        return {
            id: String(result.id),
            name: String(result.name),
            password: String(result.password),
            created: new Date(String(result.created)),
        };
    }

    public override async set(userId: string, data: UserData): Promise<void> {
        const db = await this.db;
        if (await db.get(getUserSql, [userId])) {
            await db.run(updateUserSql, [data.name, data.password, userId]);
            return;
        }

        await db.run(insertUserSql, [userId, data.name, data.password, data.created.toISOString()]);
    }

    public override async delete(userId: string): Promise<boolean> {
        const db = await this.db;
        return (await db.run(deleteUserSql, [userId])).changes > 0;
    }
}
