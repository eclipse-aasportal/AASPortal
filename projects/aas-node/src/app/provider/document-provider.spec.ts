/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { describe, beforeEach, it, expect, Mocked } from 'vitest';
import { aas, AASDocument } from 'aas-core';

import { LOGGER, Logger } from 'aas-package';

import { DocumentProvider } from './document-provider.js';
import { EndpointClientFactory } from '../client/endpoint-client-factory.js';
import { createSpyObj } from '../../test/mocks.js';
import { EndpointClient } from '../client/endpoint-client.js';
import { AAS_INDEX, AASIndex } from '../index/aas-index.js';
import { container } from 'tsyringe';

describe('DocumentProvider', function () {
    let aasProvider: DocumentProvider;
    let index: Mocked<AASIndex>;
    let clientFactory: Mocked<EndpointClientFactory>;
    let logger: Mocked<Logger>;

    beforeEach(function () {
        clientFactory = createSpyObj<EndpointClientFactory>(['create', 'testAsync']);
        clientFactory.testAsync.mockReturnValue(new Promise<void>(resolve => resolve()));
        logger = createSpyObj<Logger>(['error', 'warning', 'info']);
        index = createSpyObj<AASIndex>(['get', 'select', 'create', 'getEndpoint', 'getEndpoints', 'insert']);
        index.create.mockResolvedValue(void 0);

        container.clearInstances();
        container.registerInstance(AAS_INDEX, index);
        container.registerInstance(LOGGER, logger);
        container.registerInstance(EndpointClientFactory, clientFactory);
        container.registerSingleton(DocumentProvider);
        aasProvider = container.resolve(DocumentProvider);
    });

    describe('getDocument', () => {
        let document: AASDocument;
        let content: aas.Environment;
        let client: Mocked<EndpointClient>;

        beforeEach(() => {
            document = {
                id: 'TestAAS',
                endpoint: 'Samples',
                address: 'file:///endpoints/samples/TestAAS.json',
                assetId: 'TestAsset',
                idShort: 'TestAAS',
            };

            content = {
                assetAdministrationShells: [
                    {
                        id: 'TestAAS',
                        idShort: 'TestAAS',
                        assetInformation: {
                            globalAssetId: 'TestAsset',
                            assetKind: 'Instance',
                        },
                        modelType: 'AssetAdministrationShell',
                    },
                ],
                conceptDescriptions: [],
                submodels: [],
            };

            client = createSpyObj<EndpointClient>([
                'close',
                'getDocument',
                'getEnvironment',
                'getAllAssetAdministrationShellIdsByAssetLink',
                'open',
            ]);

            clientFactory.create.mockReturnValue(client);
        });

        it('gets a document by AAS ID (contained in index)', async () => {
            index.get.mockResolvedValue(document);
            index.getEndpoint.mockResolvedValue({
                name: 'Samples',
                type: 'FileSystem',
                url: '/a/b/c',
            });

            client.getEnvironment.mockResolvedValue(content);
            client.getDocument.mockResolvedValue(document);
            await expect(aasProvider.getDocument('Samples', 'AssetAdministrationShell', 'TestAAS')).resolves.toEqual(
                document,
            );

            expect(index.get).toHaveBeenCalledWith('Samples', 'TestAAS', 'AssetAdministrationShell');
        });

        it('gets a document by Asset ID', async () => {
            index.get.mockResolvedValue(undefined);
            client.getAllAssetAdministrationShellIdsByAssetLink.mockResolvedValue({
                result: ['TestAAS'],
                paging_metadata: { cursor: '' },
            });

            client.getEnvironment.mockResolvedValue(content);
            client.getDocument.mockResolvedValue(document);
            await expect(aasProvider.getDocument('Samples', 'Asset', 'TestAsset')).resolves.toEqual(document);
            expect(index.get).toHaveBeenCalledWith('Samples', 'TestAsset', 'Asset');
            expect(client.getAllAssetAdministrationShellIdsByAssetLink).toHaveBeenCalledWith('TestAsset');
        });

        it('throws an error if endpoint is undefined and document not contained in index', async () => {
            index.get.mockResolvedValue(undefined);
            client.getAllAssetAdministrationShellIdsByAssetLink.mockResolvedValue({
                result: [],
                paging_metadata: { cursor: '' },
            });

            await expect(aasProvider.getDocument(undefined, 'Asset', 'TestAsset')).rejects.toThrow();
        });
    });
});
