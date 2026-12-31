/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { nanoid } from 'nanoid';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { LOGGER } from 'aas-package';
import { container, singleton } from 'tsyringe';
import {
    AASEndpoint,
    AASCursor,
    AASDocument,
    flat,
    aas,
    AASDocumentId,
    isIdentifiable,
    AASPagedResult,
    PagedResult,
    isProperty,
    baseType,
    toBoolean,
    isValidDate,
    parseDate,
    parseNumber,
    isMultiLanguageProperty,
    isFile,
    isBlob,
    AASEndpointType,
    FilterExpressionParser,
} from 'aas-core';

import { Variable } from '../variable.js';
import { urlToString } from '../utilities.js';
import { getWhereClause } from './get-where-clause.js';
import {
    AASDocumentColumn,
    AASDocumentRow,
    AASDocumentUpdate,
    AASIndex,
    getSubmodelsColumnValue,
    toAbbreviation,
    toDocumentId,
} from './aas-index.js';

const LIMIT = 100;

export interface MdbEndpoint extends RowDataPacket {
    name: string;
    url: string;
    type: AASEndpointType;
    version: string | null;
    headers: string | null;
    schedule: string | null;
}

export interface MdbDocument extends RowDataPacket {
    uuid: string;
    address: string;
    idShort: string;
    assetId: string | null;
    thumbnail: string | null;
    version: string | null;
    submodels: string | null;
}

export interface MdbConceptDescriptionIds extends RowDataPacket {
    conceptDescriptionIds: string;
}

export interface MdbElement extends RowDataPacket {
    uuid: string;
    modelType: string;
    id?: string;
    idShort: string;
    stringValue?: string;
    numberValue?: number;
    dateValue?: Date;
    booleanValue?: boolean;
}

export interface DocumentCount extends RowDataPacket {
    'COUNT(*)': number;
}

/**
 * MariaDB-based implementation of the AAS index.
 */
@singleton()
export class MdbIndex implements AASIndex {
    private readonly logger = container.resolve(LOGGER);
    private readonly variable = container.resolve(Variable);
    private pool?: mysql.Pool;

    public async dispose(): Promise<void> {
        await this.pool?.end();
    }

    public async getDocumentCount(endpoint?: string): Promise<number> {
        const connection = await this.getConnection();
        try {
            if (endpoint === undefined) {
                const [results] = await connection.query<DocumentCount[]>('SELECT COUNT(*) FROM documents;');
                return results[0]['COUNT(*)'];
            }

            const [results] = await connection.query<DocumentCount[]>(
                'SELECT COUNT(*) FROM documents WHERE endpoint = ?;',
                [endpoint],
            );

            return results[0]['COUNT(*)'];
        } finally {
            connection.release();
        }
    }

    public async getEndpointCount(): Promise<number> {
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<DocumentCount[]>('SELECT COUNT(*) FROM endpoints AS count;');
            return results[0]['COUNT(*)'];
        } finally {
            connection.release();
        }
    }

    public async getEndpoints(): Promise<AASEndpoint[]> {
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<MdbEndpoint[]>('SELECT * FROM endpoints;');
            return results.map(row => this.toEndpoint(row));
        } finally {
            connection.release();
        }
    }

    public async getEndpoint(name: string): Promise<AASEndpoint> {
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<MdbEndpoint[]>('SELECT * FROM endpoints WHERE name = ?;', [name]);

            if (results.length === 0) {
                throw new Error(`An endpoint with the name "${name}" does not exist.`);
            }

            return this.toEndpoint(results[0]);
        } finally {
            connection.release();
        }
    }

    public async findEndpoint(name: string): Promise<AASEndpoint | undefined> {
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<MdbEndpoint[]>('SELECT * FROM endpoints WHERE name = ?;', [name]);

            if (results.length === 0) {
                return undefined;
            }

            return this.toEndpoint(results[0]);
        } finally {
            connection.release();
        }
    }

    public async insertEndpoint(endpoint: AASEndpoint): Promise<void> {
        const connection = await this.getConnection();
        try {
            await connection.query<mysql.ResultSetHeader>(
                'INSERT INTO endpoints (name, url, type, version, headers, schedule) VALUES (?, ?, ?, ?, ?, ?);',
                [
                    endpoint.name,
                    endpoint.url,
                    endpoint.type,
                    endpoint.version,
                    endpoint.headers ? JSON.stringify(endpoint.headers) : undefined,
                    endpoint.schedule ? JSON.stringify(endpoint.schedule) : undefined,
                ],
            );
        } finally {
            connection.release();
        }
    }

    public async updateEndpoint(endpoint: AASEndpoint): Promise<AASEndpoint> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            const [results] = await connection.query<MdbEndpoint[]>('SELECT * FROM endpoints WHERE name = ?;', [
                endpoint.name,
            ]);

            if (results.length === 0) {
                throw new Error(`An endpoint with the name "${endpoint.name}" does not exist.`);
            }

            await connection.query<mysql.ResultSetHeader>(
                'UPDATE endpoints SET url = ?, type = ?, version = ?, headers = ?, schedule = ? WHERE name = ?;',
                [
                    endpoint.url,
                    endpoint.type,
                    endpoint.version,
                    endpoint.headers ? JSON.stringify(endpoint.headers) : undefined,
                    endpoint.schedule ? JSON.stringify(endpoint.schedule) : undefined,
                    endpoint.name,
                ],
            );
            await connection.commit();
            return this.toEndpoint(results[0]);
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async deleteEndpoint(endpointName: string): Promise<boolean> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            const [results] = await connection.query<mysql.ResultSetHeader>('DELETE FROM endpoints WHERE name = ?;', [
                endpointName,
            ]);

            await this.deleteDocuments(connection, endpointName);
            await connection.commit();
            return results.affectedRows > 0;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async getDocuments(
        cursor: AASCursor,
        endpoints: string[] = [],
        expression?: string,
        language?: string,
    ): Promise<AASPagedResult> {
        const connection = await this.getConnection();
        try {
            if (cursor.next) {
                return this.getNextPage(connection, cursor.next, cursor.limit, endpoints, expression, language);
            }

            if (cursor.previous) {
                return this.getPreviousPage(connection, cursor.previous, cursor.limit, endpoints, expression, language);
            }

            if (cursor.previous === null) {
                return this.getFirstPage(connection, cursor.limit, endpoints, expression, language);
            }

            return this.getLastPage(connection, cursor.limit, endpoints, expression, language);
        } finally {
            connection.release();
        }
    }

    public async getEndpointDocuments(
        endpoint: string,
        cursor: string | undefined,
        limit: number = LIMIT,
    ): Promise<PagedResult<AASDocumentRow>> {
        let sql: string;
        const values: unknown[] = [endpoint];
        if (cursor) {
            values.push(cursor);
            sql = 'SELECT * FROM documents WHERE endpoint = ? AND id >= ? ORDER BY id LIMIT ?;';
        } else {
            sql = 'SELECT * FROM documents WHERE endpoint = ? ORDER BY id LIMIT ?;';
        }

        values.push(limit + 1);
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<MdbDocument[]>(sql, values);
            const documents = results.map(result => this.toDocumentRow(result));
            return {
                result: documents.slice(0, limit),
                paging_metadata: {
                    cursor: documents.length >= limit + 1 ? documents[limit].id : undefined,
                },
            };
        } finally {
            connection.release();
        }
    }

    public async update(endpoint: string, id: string, document: AASDocumentUpdate): Promise<void> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            const [results] = await connection.query<MdbDocument[]>(
                'SELECT uuid FROM documents WHERE endpoint = ? AND id = ?;',
                [endpoint, id],
            );

            if (results.length === 0) {
                await connection.commit();
                return;
            }

            const uuid = results[0].uuid;
            const params: mysql.QueryValues = [];
            const items: string[] = [];
            if (document.address) {
                items.push('address = ?');
                params.push(document.address);
            }

            if (document.assetId) {
                items.push('assetId = ?');
                params.push(document.assetId);
            }

            if (document.idShort) {
                items.push('idShort = ?');
                params.push(document.idShort);
            }

            if (document.thumbnail) {
                items.push('thumbnail = ?');
                params.push(document.thumbnail);
            }

            if (document.version) {
                items.push('version = ?');
                params.push(document.version);
            }

            if (document.submodels) {
                items.push('submodels = ?');
                params.push(JSON.stringify(document.submodels));
            }

            if (items.length > 0) {
                const sql = 'UPDATE documents SET ' + items.join(', ') + ' WHERE uuid = ?;';
                params.push(uuid);
                await connection.query<mysql.ResultSetHeader>(sql, params);
            }

            if (document.content?.submodels) {
                await connection.query<mysql.ResultSetHeader>('DELETE FROM elements WHERE uuid = ?;', [uuid]);
                await this.traverseEnvironment(connection, uuid, document.content);
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async insert(document: AASDocument): Promise<void> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            const uuid = nanoid();
            await connection.query<mysql.ResultSetHeader>(
                'INSERT INTO documents (uuid, address, endpoint, id, idShort, assetId, thumbnail, version, submodels) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
                [
                    uuid,
                    document.address,
                    document.endpoint,
                    document.id,
                    document.idShort,
                    document.assetId ?? null,
                    document.thumbnail ?? null,
                    document.version ?? null,
                    getSubmodelsColumnValue(document),
                ],
            );

            if (document.content) {
                await this.traverseEnvironment(connection, uuid, document.content);
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async get(
        endpoint: string | undefined,
        id: string,
        modelType: 'AssetAdministrationShell' | 'Asset' = 'AssetAdministrationShell',
    ): Promise<AASDocumentRow | undefined> {
        const connection = await this.getConnection();
        try {
            const document = endpoint
                ? await this.selectEndpointDocument(connection, endpoint, modelType, id)
                : await this.selectDocument(connection, modelType, id);

            if (!document) {
                return undefined;
            }

            return this.toDocumentRow(document);
        } finally {
            connection.release();
        }
    }

    public async select(
        endpoint: string,
        id: string,
        ...columns: AASDocumentColumn[]
    ): Promise<Partial<AASDocumentRow>> {
        const connection = await this.getConnection();
        try {
            const sql = `SELECT ${columns.join(', ')} FROM documents WHERE endpoint = ? AND id = ?`;
            const [records] = await connection.query<MdbDocument[]>(sql, [endpoint, id]);
            const record = records[0];
            const row: Partial<AASDocumentRow> = {};
            if (!record) {
                return row;
            }

            if (record.address !== undefined) {
                row.address = record.address;
            }

            if (record.idShort !== undefined) {
                row.idShort = record.idShort;
            }

            if (record.assetId != null) {
                row.assetId = record.assetId;
            }

            if (record.thumbnail != null) {
                row.thumbnail = record.thumbnail;
            }

            if (record.version != null) {
                row.version = record.version;
            }

            if (record.submodels) {
                row.submodels = JSON.parse(record.submodels) as Record<string, string | null>;
            }

            return row;
        } finally {
            connection.release();
        }
    }

    public async delete(endpointName: string, id: string): Promise<boolean> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            const uuid = await this.getUuid(connection, endpointName, id);
            if (!uuid) {
                await connection.commit();
                return false;
            }

            await connection.query<mysql.ResultSetHeader>('DELETE FROM elements WHERE uuid = ?;', [uuid]);
            await connection.query<mysql.ResultSetHeader>('DELETE FROM documents WHERE uuid = ?;', [uuid]);
            await connection.commit();
            return true;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async create(endpoint: string, id: string, env: aas.Environment): Promise<void> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            const uuid = await this.getUuid(connection, endpoint, id);
            if (uuid) {
                await this.traverseEnvironment(connection, uuid, env);
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async clear(endpoint?: string, id?: string): Promise<void> {
        const connection = await this.getConnection();
        try {
            await connection.beginTransaction();
            if (endpoint === undefined) {
                await connection.query<mysql.ResultSetHeader>('DELETE FROM elements;');
                await connection.query<mysql.ResultSetHeader>('DELETE FROM documents;');
                await connection.query<mysql.ResultSetHeader>('DELETE FROM `submodelConceptDescriptions`;');
            } else if (id) {
                const uuid = await this.getUuid(connection, endpoint, id);
                if (uuid) {
                    await connection.query<mysql.ResultSetHeader>('DELETE FROM elements WHERE uuid = ?;', [uuid]);
                }
            } else {
                await this.deleteDocuments(connection, endpoint);
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async getSubmodelConceptDescriptionIds(endpoint: string, id: string): Promise<string[]> {
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<MdbConceptDescriptionIds[]>(
                'SELECT conceptDescriptionIds FROM `submodelConceptDescriptions` WHERE endpoint = ? AND id = ?;',
                [endpoint, id],
            );

            if (results.length === 0) {
                return [];
            }

            return JSON.parse(results[0].conceptDescriptionIds) as string[];
        } finally {
            connection.release();
        }
    }

    public async setSubmodelConceptDescriptionIds(
        endpoint: string,
        id: string,
        conceptDescriptionIds: string[],
    ): Promise<void> {
        const connection = await this.getConnection();
        try {
            const [results] = await connection.query<MdbConceptDescriptionIds[]>(
                'SELECT id FROM `submodelConceptDescriptions` WHERE endpoint = ? AND id = ?;',
                [endpoint, id],
            );

            if (results.length === 0) {
                await connection.query<mysql.ResultSetHeader>(
                    'INSERT INTO `submodelConceptDescriptions` (endpoint, id, conceptDescriptionIds) VALUES (?, ?, ?);',
                    [endpoint, id, JSON.stringify(conceptDescriptionIds)],
                );
            } else {
                await connection.query<mysql.ResultSetHeader>(
                    'UPDATE `submodelConceptDescriptions` SET conceptDescriptionIds = ? WHERE endpoint = ? AND id = ?;',
                    [JSON.stringify(conceptDescriptionIds), endpoint, id],
                );
            }
        } finally {
            connection.release();
        }
    }

    private toDocumentRow(result: MdbDocument): AASDocumentRow {
        const row: AASDocumentRow = {
            address: result.address,
            endpoint: result.endpoint,
            id: result.id,
            idShort: result.idShort,
            content: null,
        };

        if (result.assetId) {
            row.assetId = result.assetId;
        }

        if (result.thumbnail) {
            row.thumbnail = result.thumbnail;
        }

        if (result.version) {
            row.version = result.version;
        }

        if (result.submodels) {
            row.submodels = JSON.parse(result.submodels);
        }

        return row;
    }

    private toDocument(result: MdbDocument): AASDocument {
        const document: AASDocument = {
            address: result.address,
            endpoint: result.endpoint,
            id: result.id,
            idShort: result.idShort,
            content: null,
        };

        if (result.assetId) {
            document.assetId = result.assetId;
        }

        if (result.thumbnail) {
            document.thumbnail = result.thumbnail;
        }

        if (result.version) {
            document.version = result.version;
        }

        return document;
    }

    private async getConnection(): Promise<mysql.PoolConnection> {
        if (!this.pool) {
            const url = new URL(this.variable.AAS_INDEX!);
            const username = url.username;
            const password = url.password;
            this.pool = await mysql.createPool({
                host: url.hostname,
                port: Number(url.port),
                database: 'aas_index',
                user: username,
                password: password,
            });

            this.logger.info(`AAS index connected to ${urlToString(this.variable.AAS_INDEX)}.`);
        }

        return await this.pool.getConnection();
    }

    private async deleteDocuments(connection: mysql.Connection, endpointName: string): Promise<void> {
        const [results] = await connection.query<MdbDocument[]>('SELECT uuid FROM documents WHERE endpoint = ?;', [
            endpointName,
        ]);

        await connection.query<mysql.ResultSetHeader>('DELETE FROM documents WHERE endpoint = ?;', [endpointName]);
        await connection.query<mysql.ResultSetHeader>('DELETE FROM `submodelConceptDescriptions` WHERE endpoint = ?;', [
            endpointName,
        ]);

        for (const document of results) {
            await connection.query<mysql.ResultSetHeader>('DELETE FROM elements WHERE uuid = ?;', [document.uuid]);
        }
    }

    private async getUuid(connection: mysql.Connection, endpointName: string, id: string): Promise<string | undefined> {
        const [results] = await connection.query<MdbDocument[]>(
            'SELECT uuid FROM documents WHERE endpoint = ? AND id = ?;',
            [endpointName, id],
        );

        if (results.length === 0) {
            return undefined;
        }

        return results[0].uuid;
    }

    private async getFirstPage(
        connection: mysql.Connection,
        limit: number,
        endpoints: string[],
        expression?: string,
        language?: string,
    ): Promise<AASPagedResult> {
        let sql: string;
        const values: unknown[] = [];
        if (expression) {
            if (endpoints.length > 0) {
                sql = `SELECT d.* FROM documents AS d WHERE d.endpoint IN ('${endpoints.join(
                    "','",
                )}') AND (${this.createWhereClause(expression, values, language)}) ORDER BY d.endpoint, d.id LIMIT ?;`;
            } else {
                sql = `SELECT d.* FROM documents AS d WHERE ${this.createWhereClause(
                    expression,
                    values,
                    language,
                )} ORDER BY d.endpoint, d.id LIMIT ?;`;
            }
        } else {
            if (endpoints.length > 0) {
                sql = `SELECT * FROM documents WHERE endpoint IN ('${endpoints.join(
                    "','",
                )}') ORDER BY endpoint, id LIMIT ?;`;
            } else {
                sql = 'SELECT * FROM documents ORDER BY endpoint, id LIMIT ?;';
            }
        }

        values.push(limit + 1);
        const [results] = await connection.query<MdbDocument[]>(sql, values);
        const documents = results.map(result => this.toDocument(result));

        return {
            previous: null,
            documents: documents.slice(0, limit),
            next: documents.length >= limit + 1 ? toDocumentId(documents[limit]) : null,
        };
    }

    private async getNextPage(
        connection: mysql.Connection,
        current: AASDocumentId,
        limit: number,
        endpoints: string[],
        expression?: string,
        language?: string,
    ): Promise<AASPagedResult> {
        let sql: string;
        const values: unknown[] = [current.endpoint, current.endpoint, current.id];

        if (expression) {
            if (endpoints.length > 0) {
                sql = `SELECT d.* FROM documents AS d WHERE d.endpoint IN ('${endpoints.join(
                    '","',
                )}') AND (d.endpoint > ? OR (d.endpoint = ? AND d.id >= ?)) AND (${this.createWhereClause(
                    expression,
                    values,
                    language,
                )}) ORDER BY d.endpoint, d.id LIMIT ?;`;
            } else {
                sql = `SELECT d.* FROM documents AS d WHERE (d.endpoint > ? OR (d.endpoint = ? AND d.id >= ?)) AND (${this.createWhereClause(
                    expression,
                    values,
                    language,
                )}) ORDER BY d.endpoint, d.id LIMIT ?;`;
            }
        } else {
            if (endpoints.length > 0) {
                sql = `SELECT * FROM documents WHERE endpoint IN ('${endpoints.join(
                    "','",
                )}') AND (endpoint > ? OR (endpoint = ? AND id >= ?)) ORDER BY endpoint, id LIMIT ?;`;
            } else {
                sql =
                    'SELECT * FROM documents WHERE (endpoint > ? OR (endpoint = ? AND id >= ?)) ORDER BY endpoint, id LIMIT ?;';
            }
        }

        values.push(limit + 1);
        const [results] = await connection.query<MdbDocument[]>(sql, values);
        const documents = results.map(result => this.toDocument(result));

        return {
            previous: current,
            documents: documents.slice(0, limit),
            next: documents.length >= limit + 1 ? toDocumentId(documents[limit]) : null,
        };
    }

    private async getPreviousPage(
        connection: mysql.Connection,
        current: AASDocumentId,
        limit: number,
        endpoints: string[],
        expression?: string,
        language?: string,
    ): Promise<AASPagedResult> {
        let sql: string;
        const values: unknown[] = [current.endpoint, current.endpoint, current.id];

        if (expression) {
            if (endpoints.length > 0) {
                sql = `SELECT d.* FROM documents AS d WHERE d.endpoint IN ('${endpoints.join(
                    "','",
                )}') AND (d.endpoint < ? OR (d.endpoint = ? AND d.id < ?)) AND (${this.createWhereClause(
                    expression,
                    values,
                    language,
                )}) ORDER BY d.endpoint DESC, d.id DESC LIMIT ?;`;
            } else {
                sql = `SELECT d.* FROM documents AS d WHERE (d.endpoint < ? OR (d.endpoint = ? AND d.id < ?)) AND (${this.createWhereClause(
                    expression,
                    values,
                    language,
                )}) ORDER BY d.endpoint DESC, d.id DESC LIMIT ?;`;
            }
        } else {
            if (endpoints.length > 0) {
                sql = `SELECT * FROM documents WHERE endpoint IN ('${endpoints.join(
                    "','",
                )}') AND (endpoint < ? OR (endpoint = ? AND id < ?)) ORDER BY endpoint DESC, id DESC LIMIT ?;`;
            } else {
                sql =
                    'SELECT * FROM documents WHERE (endpoint < ? OR (endpoint = ? AND id < ?)) ORDER BY endpoint DESC, id DESC LIMIT ?;';
            }
        }

        values.push(limit + 1);
        const [results] = await connection.query<MdbDocument[]>(sql, values);
        const documents = results.map(result => this.toDocument(result));

        return {
            previous: documents.length >= limit + 1 ? toDocumentId(documents[limit - 1]) : null,
            documents: documents.slice(0, limit).reverse(),
            next: current,
        };
    }

    private async getLastPage(
        connection: mysql.Connection,
        limit: number,
        endpoints: string[],
        expression?: string,
        language?: string,
    ): Promise<AASPagedResult> {
        let sql: string;
        const values: unknown[] = [];
        if (expression) {
            if (endpoints.length > 0) {
                sql = `SELECT d.* FROM documents AS d WHERE d.endpoint IN ('${endpoints.join(
                    "','",
                )}') AND (${this.createWhereClause(
                    expression,
                    values,
                    language,
                )}) ORDER BY d.endpoint DESC, d.id DESC LIMIT ?;`;
            } else {
                sql = `SELECT d.* FROM documents AS d WHERE ${this.createWhereClause(
                    expression,
                    values,
                    language,
                )} ORDER BY d.endpoint DESC, d.id DESC LIMIT ?;`;
            }
        } else {
            if (endpoints.length > 0) {
                sql = `SELECT * FROM documents WHERE endpoint IN ('${endpoints.join(
                    "','",
                )}') ORDER BY endpoint DESC, id DESC LIMIT ?;`;
            } else {
                sql = 'SELECT * FROM documents ORDER BY endpoint DESC, id DESC LIMIT ?;';
            }
        }

        values.push(limit + 1);
        const [results] = await connection.query<MdbDocument[]>(sql, values);
        const documents = results.map(result => this.toDocument(result));

        return {
            previous: documents.length >= limit + 1 ? toDocumentId(documents[limit - 1]) : null,
            documents: documents.slice(0, limit).reverse(),
            next: null,
        };
    }

    private createWhereClause(expression: string, values: unknown[], language?: string): string {
        const parser = new FilterExpressionParser(expression, language);
        if (parser.expressionType === 'model-type') {
            return getWhereClause(parser.clause, values);
        }

        const query = parser.clause
            .flatMap(item => item.andConditions)
            .map(word => {
                const s = String(word);
                return s.indexOf(' ') >= 0 ? `"${s}"` : s;
            })
            .join(' ');

        values.push(query);
        values.push(query);

        return (
            'MATCH(d.idShort, d.id, d.assetId) AGAINST(? IN BOOLEAN MODE) OR ' +
            'EXISTS (SELECT 1 FROM elements AS e WHERE e.uuid = d.uuid AND MATCH(e.id, e.idShort, e.stringValue) ' +
            'AGAINST(? IN BOOLEAN MODE))'
        );
    }

    private async selectEndpointDocument(
        connection: mysql.Connection,
        endpoint: string,
        modelType: 'AssetAdministrationShell' | 'Asset',
        id: string,
    ): Promise<MdbDocument | undefined> {
        const [results] = await connection.query<MdbDocument[]>(
            modelType === 'AssetAdministrationShell'
                ? 'SELECT * FROM documents WHERE endpoint = ? AND id = ?'
                : 'SELECT * FROM documents WHERE endpoint = ? AND assetId = ?',
            [endpoint, id],
        );

        if (results.length === 0) {
            return undefined;
        }

        return results[0];
    }

    private async selectDocument(
        connection: mysql.Connection,
        modelType: 'AssetAdministrationShell' | 'Asset',
        id: string,
    ): Promise<MdbDocument | undefined> {
        const [results] = await connection.query<MdbDocument[]>(
            modelType === 'AssetAdministrationShell'
                ? 'SELECT * FROM documents WHERE id = ?'
                : 'SELECT * FROM documents WHERE assetId = ?',
            [id],
        );

        if (results.length === 0) {
            return undefined;
        }

        return results[0];
    }

    private async traverseEnvironment(
        connection: mysql.Connection,
        documentId: string,
        env: aas.Environment,
    ): Promise<void> {
        if (env.submodels === undefined) {
            return;
        }

        for (const submodel of env.submodels) {
            for (const referable of flat(submodel)) {
                if (referable.idShort) {
                    await this.writeElement(connection, documentId, referable);
                }
            }
        }
    }

    private async writeElement(connection: mysql.Connection, uuid: string, referable: aas.Referable): Promise<void> {
        await connection.query<mysql.ResultSetHeader>(
            'INSERT INTO elements (uuid, modelType, id, idShort, stringValue, numberValue, dateValue, booleanValue, bigintValue) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
            [
                uuid,
                toAbbreviation(referable),
                isIdentifiable(referable) ? referable.id : undefined,
                referable.idShort,
                this.toStringValue(referable),
                this.toNumberValue(referable),
                this.toDateValue(referable),
                this.toBooleanValue(referable),
                this.toBigintValue(referable),
            ],
        );
    }

    private toStringValue(referable: aas.Referable): string | undefined {
        if (isProperty(referable)) {
            return referable.value;
        }

        if (isMultiLanguageProperty(referable)) {
            if (!Array.isArray(referable.value) || referable.value.length === 0) {
                return undefined;
            }

            return Array.from(new Set(referable.value.map(item => item.text))).join(' ');
        }

        if (isFile(referable)) {
            return referable.value ?? referable.contentType;
        }

        if (isBlob(referable)) {
            return referable.contentType;
        }

        return undefined;
    }

    private toNumberValue(referable: aas.Referable): number | undefined {
        if (!isProperty(referable) || !referable.value || baseType(referable.valueType) !== 'number') {
            return undefined;
        }

        const value = parseNumber(referable.value);
        if (Number.isNaN(value)) {
            return undefined;
        }

        return value;
    }

    private toDateValue(referable: aas.Referable): Date | undefined {
        if (!isProperty(referable) || !referable.value || baseType(referable.valueType) !== 'Date') {
            return undefined;
        }

        const value = parseDate(referable.value);
        return isValidDate(value) ? value : undefined;
    }

    private toBooleanValue(referable: aas.Referable): boolean | undefined {
        if (!isProperty(referable) || !referable.value || baseType(referable.valueType) !== 'boolean') {
            return undefined;
        }

        return toBoolean(referable.value);
    }

    private toBigintValue(referable: aas.Referable): bigint | undefined {
        if (!isProperty(referable) || !referable.value || baseType(referable.valueType) !== 'bigint') {
            return undefined;
        }

        try {
            return BigInt(referable.value);
        } catch {
            return undefined;
        }
    }

    private toEndpoint(result: MdbEndpoint): AASEndpoint {
        const endpoint: AASEndpoint = {
            name: result.name,
            url: result.url,
            type: result.type,
        };

        if (result.version) {
            endpoint.version = result.version;
        }

        if (result.headers) {
            endpoint.headers = JSON.parse(result.headers);
        }

        if (result.schedule) {
            endpoint.schedule = JSON.parse(result.schedule);
        }

        return endpoint;
    }
}
