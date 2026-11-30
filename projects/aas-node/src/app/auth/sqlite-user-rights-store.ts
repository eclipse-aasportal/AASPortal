/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container } from 'tsyringe';
import { AASEndpointAuth, ApplicationError, UserRole } from 'aas-core';
import { createEndpoint, LOGGER, Logger, SqliteClient } from 'aas-package';

import { Rights, UserRightsStore } from './user-rights-store.js';
import { SqliteConnectionProvider } from '../sqlite-connection-provider.js';
import { Variable } from '../variable.js';
import { ERRORS } from '../errors.js';

const initDatabase = `
CREATE TABLE IF NOT EXISTS userRights (
	id TEXT PRIMARY KEY,
	role TEXT,
    endpoints TEXT
);
`;

const getUserRoleSql = 'SELECT role FROM userRights WHERE id = ?';
const getEndpointsSql = 'SELECT endpoints FROM userRights WHERE id = ?';
const addUserRightsSql = 'INSERT INTO userRights (id, role, endpoints) VALUES (?, ?, ?)';
const updateUserRightsRoleSql = 'UPDATE userRights SET role = ? WHERE id = ?';
const updateUserRightsEndpointsSql = 'UPDATE userRights SET endpoints = ? WHERE id = ?';
const deleteUserRightsSql = 'DELETE FROM userRights WHERE id = ?';

export class SqliteUserRightsStore implements UserRightsStore {
    private readonly logger: Logger = container.resolve(LOGGER);
    private readonly connectionProvider = container.resolve(SqliteConnectionProvider);
    private readonly variable = container.resolve(Variable);
    private readonly db: Promise<SqliteClient>;

    public constructor() {
        this.db = this.connectionProvider
            .getClient(this.variable.USER_RIGHTS_STORE, createEndpoint('aasportal-users'))
            .then(async db => {
                await db.exec(initDatabase);
                await this.setupDefaultAdmin(db);
                this.logger.info(`Using SQLite user rights store "${this.variable.USER_RIGHTS_STORE}".`);
                return db;
            })
            .catch(err => {
                this.logger.error(`Failed to initialize SQLite user rights store: ${err}`);
                throw err;
            });
    }

    public async getRole(userId: string): Promise<UserRole> {
        const db = await this.db;
        const value = await db.get(getUserRoleSql, [userId]);
        if (!value) {
            await db.run(addUserRightsSql, [userId, UserRole.user, JSON.stringify([])]);
            return UserRole.user;
        }

        return value.role as UserRole;
    }

    public async getEndpoints(userId: string): Promise<AASEndpointAuth[]> {
        const db = await this.db;
        const value = await db.get(getEndpointsSql, [userId]);
        if (!value) {
            return [];
        }

        return JSON.parse(String(value.endpoints));
    }

    public async add(userId: string, rights: Rights): Promise<void> {
        const db = await this.db;
        await db.run(addUserRightsSql, [userId, rights.role, JSON.stringify(rights.endpoints)]);
    }

    public async update(userId: string, rights: Partial<Rights>): Promise<void> {
        const db = await this.db;
        if (rights.role !== undefined) {
            const result = await db.run(updateUserRightsRoleSql, [rights.role, userId]);
            if (result.changes === 0) {
                throw new ApplicationError(ERRORS.USER_RIGHTS_NOT_FOUND, { id: userId }, 404);
            }
        }

        if (rights.endpoints !== undefined) {
            await db.run(updateUserRightsEndpointsSql, [JSON.stringify(rights.endpoints), userId]);
        }
    }

    public async delete(userId: string): Promise<void> {
        const db = await this.db;
        await db.run(deleteUserRightsSql, [userId]);
    }

    private async setupDefaultAdmin(db: SqliteClient): Promise<void> {
        const adminId = this.variable.DEFAULT_ADMIN;
        if (!adminId) {
            return;
        }

        const value = await db.get(getUserRoleSql, [adminId]);
        if (!value) {
            await db.run(addUserRightsSql, [adminId, UserRole.admin, JSON.stringify([])]);
            this.logger.info(`"${adminId}" is set up as default admin.`);
        }
    }
}
