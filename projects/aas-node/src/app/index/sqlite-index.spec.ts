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
import { AASDocument, AASEndpoint } from 'aas-core';
import { LOGGER, Logger, SqliteClient, SqliteClientProvider } from 'aas-package';
import { createSpyObj } from '../../test/mocks.js';
import { Variable } from '../variable.js';
import { SqliteIndex } from './sqlite-index.js';

describe('SqliteIndex', () => {
    let index: SqliteIndex;
    let logger: Mocked<Logger>;
    let connectionProvider: Mocked<SqliteClientProvider>;
    let db: DatabaseSync;
    let client: Mocked<SqliteClient>;

    beforeEach(() => {
        db = new DatabaseSync(':memory:');
        logger = createSpyObj<Logger>(['error', 'info']);
        client = createSpyObj<SqliteClient>(['exec', 'get', 'all', 'run', 'transaction']);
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

        client.transaction.mockImplementation(async fn => fn(client));
        connectionProvider = createSpyObj<SqliteClientProvider>(['getClient']);
        connectionProvider.getClient.mockResolvedValue(client);

        container.clearInstances();
        container.registerInstance(LOGGER, logger);
        container.registerInstance(Variable, createSpyObj<Variable>([], { AAS_INDEX: ':memory:' }));
        container.registerInstance(SqliteClientProvider, connectionProvider);
        container.registerSingleton(SqliteIndex);
        index = container.resolve(SqliteIndex);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetAllMocks();
        vi.clearAllMocks();
        db.close();
    });

    function createDocument(index: number = 1, endpoint = 'Endpoint 1'): AASDocument {
        return {
            address: `https://example.com/aas-${index}`,
            endpoint,
            id: `aas-${index}`,
            idShort: `AAS ${index}`,
            assetId: `asset-${index}`,
            content: null,
        };
    }

    function createEndpoint(name: string = 'Endpoint 1'): AASEndpoint {
        return {
            name,
            url: `https://example.com/${name}`,
            type: 'AAS_API',
        };
    }

    async function insertEndpoints(...names: string[]): Promise<void> {
        for (const name of names) {
            await index.insertEndpoint(createEndpoint(name));
        }
    }

    it('should be created', () => {
        expect(index).toBeTruthy();
    });

    it('lets scanner connections use the existing SQLite host', async () => {
        await index.insertEndpoint(createEndpoint());
        const scannerConnection = createSpyObj<SqliteClientProvider>(['getClient']);
        scannerConnection.getClient.mockResolvedValue(client);

        const scannerClient = await scannerConnection.getClient(':memory:');
        await expect(scannerClient.get<{ count: number }>('SELECT COUNT(*) AS count FROM endpoints')).resolves.toEqual({
            count: 1,
        });

        expect(scannerConnection.getClient).toHaveBeenCalledExactlyOnceWith(':memory:');
    });

    it('stores, updates, and deletes endpoints', async () => {
        await index.insertEndpoint(createEndpoint());

        await expect(index.getEndpointCount()).resolves.toBe(1);
        await expect(index.findEndpoint('Endpoint 1')).resolves.toEqual(createEndpoint());

        const updatedEndpoint = { ...createEndpoint(), url: 'https://example.com/updated', version: '3.0' };
        await expect(index.updateEndpoint(updatedEndpoint)).resolves.toEqual(createEndpoint());
        await expect(index.getEndpoint('Endpoint 1')).resolves.toEqual(updatedEndpoint);

        await expect(index.deleteEndpoint('Endpoint 1')).resolves.toBe(true);
        await expect(index.findEndpoint('Endpoint 1')).resolves.toBeUndefined();
    });

    it('counts documents and returns endpoint pages in identifier order', async () => {
        await insertEndpoints('Endpoint 1', 'Endpoint 2');
        await index.insert(createDocument(2));
        await index.insert(createDocument(1));
        await index.insert(createDocument(3, 'Endpoint 2'));

        await expect(index.getDocumentCount()).resolves.toBe(3);
        await expect(index.getDocumentCount('Endpoint 1')).resolves.toBe(2);
        await expect(index.getEndpointDocuments('Endpoint 1', undefined, 1)).resolves.toEqual({
            result: [expect.objectContaining({ id: 'aas-1' })],
            paging_metadata: { cursor: 'aas-2' },
        });

        await expect(index.getEndpointDocuments('Endpoint 1', 'aas-2', 1)).resolves.toEqual({
            result: [expect.objectContaining({ id: 'aas-2' })],
            paging_metadata: { cursor: undefined },
        });
    });

    it('deletes a document and reports when it is absent', async () => {
        await insertEndpoints('Endpoint 1');
        await index.insert(createDocument());

        await expect(index.delete('Endpoint 1', 'aas-1')).resolves.toBe(true);
        await expect(index.get('Endpoint 1', 'aas-1')).resolves.toBeUndefined();
        await expect(index.delete('Endpoint 1', 'aas-1')).resolves.toBe(false);
    });

    it('clears documents and concept descriptions for an endpoint', async () => {
        await insertEndpoints('Endpoint 1', 'Endpoint 2');
        await index.insert(createDocument(1));
        await index.insert(createDocument(2, 'Endpoint 2'));
        await index.setSubmodelConceptDescriptionIds('Endpoint 1', 'submodel-1', ['concept-description-1']);

        await index.clear('Endpoint 1');

        await expect(index.getDocumentCount('Endpoint 1')).resolves.toBe(0);
        await expect(index.getDocumentCount('Endpoint 2')).resolves.toBe(1);
        await expect(index.getSubmodelConceptDescriptionIds('Endpoint 1', 'submodel-1')).resolves.toEqual([]);
    });

    it('commits a no-op document update', async () => {
        await insertEndpoints('Endpoint 1');
        const document = createDocument();

        await index.update(document.endpoint, document.id, document);

        await expect(index.insert(document)).resolves.toBeUndefined();
    });

    describe('update', () => {
        it('updates the indexed asset identifier', async () => {
            await insertEndpoints('Endpoint 1');
            const doc = createDocument(1);
            await index.insert(doc);
            await index.update(doc.endpoint, doc.id, { assetId: 'asset-2' });

            await expect(index.get('Endpoint 1', 'asset-1', 'Asset')).resolves.toBeUndefined();
            await expect(index.get('Endpoint 1', 'asset-2', 'Asset')).resolves.toMatchObject({ id: 'aas-1' });
            expect(client.run).toHaveBeenCalledWith('UPDATE documents SET assetId = ? WHERE uuid = ?', [
                'asset-2',
                expect.any(String),
            ]);
        });

        it('updates empty strings and clears nullable fields', async () => {
            await insertEndpoints('Endpoint 1');
            const doc = { ...createDocument(1), thumbnail: 'thumbnail-url', version: '1.0' };
            await index.insert(doc);

            await index.update(doc.endpoint, doc.id, {
                address: '',
                assetId: '',
                idShort: '',
                version: '',
                thumbnail: null,
            });

            expect(
                db
                    .prepare(
                        'SELECT address, assetId, idShort, version, thumbnail FROM documents WHERE endpoint = ? AND id = ?',
                    )
                    .get('Endpoint 1', 'aas-1'),
            ).toEqual({
                address: '',
                assetId: '',
                idShort: '',
                version: '',
                thumbnail: null,
            });
        });
    });

    it('gets stored submodel concept-description identifiers', async () => {
        await insertEndpoints('Endpoint 1');
        await index.setSubmodelConceptDescriptionIds('Endpoint 1', 'submodel-1', [
            'concept-description-1',
            'concept-description-2',
        ]);

        await expect(index.getSubmodelConceptDescriptionIds('Endpoint 1', 'submodel-1')).resolves.toEqual([
            'concept-description-1',
            'concept-description-2',
        ]);
    });

    describe('getDocuments forward', () => {
        beforeEach(async () => {
            await insertEndpoints('Endpoint 1', 'Endpoint 2');
            for (let i = 1; i <= 5; ++i) {
                await index.insert(createDocument(i, `Endpoint ${1}`));
            }

            for (let i = 6; i <= 10; ++i) {
                await index.insert(createDocument(i, `Endpoint ${2}`));
            }
        });

        it('returns all documents', async () => {
            const page1 = await index.getDocuments({ previous: null, limit: 4 });
            const page2 = await index.getDocuments({ limit: 4, next: page1.next });
            const page3 = await index.getDocuments({ limit: 4, next: page2.next });
            expect(page1.documents.map(item => item.id)).toEqual(['aas-1', 'aas-2', 'aas-3', 'aas-4']);
            expect(page2.documents.map(item => item.id)).toEqual(['aas-5', 'aas-10', 'aas-6', 'aas-7']);
            expect(page3.documents.map(item => item.id)).toEqual(['aas-8', 'aas-9']);
        });

        it('returns all documents overall endpoints', async () => {
            const page1 = await index.getDocuments({ previous: null, limit: 4 }, ['Endpoint 1', 'Endpoint 2']);
            const page2 = await index.getDocuments({ limit: 4, next: page1.next }, ['Endpoint 1', 'Endpoint 2']);
            const page3 = await index.getDocuments({ limit: 4, next: page2.next }, ['Endpoint 1', 'Endpoint 2']);
            expect(page1.documents.map(item => item.id)).toEqual(['aas-1', 'aas-2', 'aas-3', 'aas-4']);
            expect(page2.documents.map(item => item.id)).toEqual(['aas-5', 'aas-10', 'aas-6', 'aas-7']);
            expect(page3.documents.map(item => item.id)).toEqual(['aas-8', 'aas-9']);
        });

        it('returns all documents of Endpoint 1', async () => {
            const page1 = await index.getDocuments({ previous: null, limit: 2 }, ['Endpoint 1']);
            const page2 = await index.getDocuments({ limit: 2, next: page1.next }, ['Endpoint 1']);
            const page3 = await index.getDocuments({ limit: 2, next: page2.next }, ['Endpoint 1']);
            expect(page1.documents.map(item => item.id)).toEqual(['aas-1', 'aas-2']);
            expect(page2.documents.map(item => item.id)).toEqual(['aas-3', 'aas-4']);
            expect(page3.documents.map(item => item.id)).toEqual(['aas-5']);
        });
    });

    describe('getDocuments reward', () => {
        beforeEach(async () => {
            await insertEndpoints('Endpoint 1', 'Endpoint 2');
            for (let i = 1; i <= 5; ++i) {
                await index.insert(createDocument(i, `Endpoint ${1}`));
            }

            for (let i = 6; i <= 10; ++i) {
                await index.insert(createDocument(i, `Endpoint ${2}`));
            }
        });

        it('returns all documents', async () => {
            const page1 = await index.getDocuments({ limit: 4, next: null });
            const page2 = await index.getDocuments({ previous: page1.previous, limit: 4 });
            const page3 = await index.getDocuments({ previous: page2.previous, limit: 4 });
            expect(page1.documents.map(item => item.id)).toEqual(['aas-6', 'aas-7', 'aas-8', 'aas-9']);
            expect(page2.documents.map(item => item.id)).toEqual(['aas-3', 'aas-4', 'aas-5', 'aas-10']);
            expect(page3.documents.map(item => item.id)).toEqual(['aas-1', 'aas-2']);
        });

        it('returns all documents overall endpoints', async () => {
            const page1 = await index.getDocuments({ limit: 4, next: null }, ['Endpoint 1', 'Endpoint 2']);
            const page2 = await index.getDocuments({ previous: page1.previous, limit: 4 }, [
                'Endpoint 1',
                'Endpoint 2',
            ]);

            const page3 = await index.getDocuments({ previous: page2.previous, limit: 4 }, [
                'Endpoint 1',
                'Endpoint 2',
            ]);

            expect(page1.documents.map(item => item.id)).toEqual(['aas-6', 'aas-7', 'aas-8', 'aas-9']);
            expect(page2.documents.map(item => item.id)).toEqual(['aas-3', 'aas-4', 'aas-5', 'aas-10']);
            expect(page3.documents.map(item => item.id)).toEqual(['aas-1', 'aas-2']);
        });

        it('returns all documents of Endpoint 2', async () => {
            const page1 = await index.getDocuments({ limit: 2, next: null }, ['Endpoint 2']);
            const page2 = await index.getDocuments({ previous: page1.previous, limit: 2 }, ['Endpoint 2']);
            const page3 = await index.getDocuments({ previous: page2.previous, limit: 2 }, ['Endpoint 2']);
            expect(page1.documents.map(item => item.id)).toEqual(['aas-8', 'aas-9']);
            expect(page2.documents.map(item => item.id)).toEqual(['aas-6', 'aas-7']);
            expect(page3.documents.map(item => item.id)).toEqual(['aas-10']);
        });
    });

    describe('select', () => {
        it('returns selected columns of a document', async () => {
            await insertEndpoints('Endpoint 1');
            await index.insert(createDocument(1, 'Endpoint 1'));

            const result = await index.select('Endpoint 1', 'aas-1', 'assetId', 'idShort');
            expect(result).toEqual({
                assetId: 'asset-1',
                idShort: 'AAS 1',
            });
        });
    });
});
