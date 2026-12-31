/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { container } from 'tsyringe';
import { aas, AASDocument, AASEndpoint, PagedResult } from 'aas-core';
import { afterEach, beforeEach, describe, expect, it, Mocked, vi } from 'vitest';
import { createSpyObj } from '../../test/mocks.js';
import { AASDocumentRow, AASIndex } from '../index/aas-index.js';
import { Variable } from '../variable.js';
import { EndpointScan } from './endpoint-scan.js';

class TestEndpointScan extends EndpointScan {
    public readonly openMock = vi.fn<() => Promise<void>>();
    public readonly closeMock = vi.fn<() => Promise<void>>();
    public readonly getDocumentsMock = vi.fn<(cursor: string | undefined) => Promise<PagedResult<AASDocument>>>();
    public readonly hasDocumentMock = vi.fn<(address: string) => Promise<boolean>>();
    public readonly getThumbnailMock = vi.fn<(address: string) => Promise<string | undefined>>();
    public readonly getSubmodelsMock = vi.fn<(cursor: string | undefined) => Promise<PagedResult<aas.Submodel>>>();
    public readonly getConceptDescriptionsMock =
        vi.fn<(cursor: string | undefined) => Promise<PagedResult<aas.ConceptDescription>>>();

    public constructor(endpoint: AASEndpoint) {
        super(endpoint);
        this.openMock.mockResolvedValue(void 0);
        this.closeMock.mockResolvedValue(void 0);
        this.getDocumentsMock.mockResolvedValue(emptyPage<AASDocument>());
        this.hasDocumentMock.mockResolvedValue(true);
        this.getThumbnailMock.mockResolvedValue(undefined);
        this.getSubmodelsMock.mockResolvedValue(emptyPage<aas.Submodel>());
        this.getConceptDescriptionsMock.mockResolvedValue(emptyPage<aas.ConceptDescription>());
    }

    protected override open(): Promise<void> {
        return this.openMock();
    }

    protected override close(): Promise<void> {
        return this.closeMock();
    }

    protected override getDocuments(cursor: string | undefined): Promise<PagedResult<AASDocument>> {
        return this.getDocumentsMock(cursor);
    }

    protected override hasDocument(address: string): Promise<boolean> {
        return this.hasDocumentMock(address);
    }

    protected override getThumbnail(address: string): Promise<string | undefined> {
        return this.getThumbnailMock(address);
    }

    protected override getSubmodels(cursor: string | undefined): Promise<PagedResult<aas.Submodel>> {
        return this.getSubmodelsMock(cursor);
    }

    protected override getConceptDescriptions(
        cursor: string | undefined,
    ): Promise<PagedResult<aas.ConceptDescription>> {
        return this.getConceptDescriptionsMock(cursor);
    }
}

describe('EndpointScan', () => {
    let endpoint: AASEndpoint;
    let index: Mocked<AASIndex>;
    let scan: TestEndpointScan;

    beforeEach(() => {
        endpoint = {
            name: 'Endpoint',
            type: 'AAS_API',
            url: 'https://example.org',
        };

        index = createSpyObj<AASIndex>([
            'get',
            'insert',
            'update',
            'getEndpointDocuments',
            'delete',
            'clear',
            'create',
            'select',
            'setSubmodelConceptDescriptionIds',
        ]);

        index.get.mockResolvedValue(undefined);
        index.insert.mockResolvedValue(void 0);
        index.update.mockResolvedValue(void 0);
        index.getEndpointDocuments.mockResolvedValue(emptyPage<AASDocumentRow>());
        index.delete.mockResolvedValue(true);
        index.clear.mockResolvedValue(void 0);
        index.create.mockResolvedValue(void 0);
        index.select.mockResolvedValue({ submodels: {} });
        index.setSubmodelConceptDescriptionIds.mockResolvedValue(void 0);

        container.clearInstances();
        container.registerInstance(Variable, new Variable());
        scan = new TestEndpointScan(endpoint);
    });

    afterEach(() => {
        scan.dispose();
        vi.restoreAllMocks();
    });

    it('adds a new shell and creates its submodel index', async () => {
        const document = createDocument('shell-1', 'sm-1');
        const submodel = createSubmodel('sm-1', '1.2');
        scan.getDocumentsMock.mockResolvedValue(page([document]));
        scan.getSubmodelsMock.mockResolvedValue(page([submodel]));

        const add = vi.fn();
        scan.on('add', add);

        await scan.scan(index, endpoint);

        expect(index.insert).toHaveBeenCalledWith(document);
        expect(index.clear).toHaveBeenCalledWith('Endpoint', 'shell-1');
        expect(index.create).toHaveBeenCalledWith('Endpoint', 'shell-1', { submodels: [submodel] });
        expect(index.update).toHaveBeenCalledWith('Endpoint', 'shell-1', {
            submodels: { 'sm-1': '1.2' },
        });
        expect(index.setSubmodelConceptDescriptionIds).toHaveBeenCalledWith('Endpoint', 'sm-1', []);
        expect(add).toHaveBeenCalledWith(scan, document);
        expect(scan.openMock).toHaveBeenCalled();
        expect(scan.closeMock).toHaveBeenCalled();
    });

    it('updates changed document fields for an existing shell', async () => {
        const document = createDocument('shell-1');
        document.idShort = 'new-short';
        document.assetId = 'asset-2';
        document.version = '2';
        scan.getDocumentsMock.mockResolvedValue(page([document]));
        index.get.mockResolvedValue({
            address: document.address,
            endpoint: document.endpoint,
            id: document.id,
            idShort: 'old-short',
            assetId: 'asset-1',
            version: '1',
        });

        const update = vi.fn();
        scan.on('update', update);

        await scan.scan(index, endpoint);

        expect(index.update).toHaveBeenCalledWith('Endpoint', document.id, {
            idShort: 'new-short',
            assetId: 'asset-2',
            version: '2',
        });
        expect(update).toHaveBeenCalledWith(scan, document);
    });

    it('deletes an indexed shell that no longer exists at the endpoint', async () => {
        const document: AASDocumentRow = {
            address: '/shell-1',
            endpoint: 'Endpoint',
            id: 'shell-1',
            idShort: 'shell-1',
        };
        index.getEndpointDocuments.mockResolvedValue(page([document]));
        scan.hasDocumentMock.mockResolvedValue(false);

        const deleted = vi.fn();
        scan.on('delete', deleted);

        await scan.scan(index, endpoint);

        expect(index.delete).toHaveBeenCalledWith('Endpoint', 'shell-1');
        expect(deleted).toHaveBeenCalledWith(scan, document);
    });

    it('fetches and indexes a missing thumbnail', async () => {
        const document: AASDocumentRow = {
            address: '/shell-1',
            endpoint: 'Endpoint',
            id: 'shell-1',
            idShort: 'shell-1',
        };
        index.getEndpointDocuments.mockResolvedValue(page([document]));
        scan.hasDocumentMock.mockResolvedValue(true);
        scan.getThumbnailMock.mockResolvedValue('blob:thumbnail');

        const updated = vi.fn();
        scan.on('update', updated);

        await scan.scan(index, endpoint);

        expect(scan.getThumbnailMock).toHaveBeenCalledWith('/shell-1');
        expect(index.update).toHaveBeenCalledWith('Endpoint', 'shell-1', { thumbnail: 'blob:thumbnail' });
        expect(updated).toHaveBeenCalledWith(scan, document);
    });

    it('does not refetch a thumbnail that is already indexed', async () => {
        const document: AASDocumentRow = {
            address: '/shell-1',
            endpoint: 'Endpoint',
            id: 'shell-1',
            idShort: 'shell-1',
            thumbnail: 'blob:existing',
        };
        index.getEndpointDocuments.mockResolvedValue(page([document]));

        await scan.scan(index, endpoint);

        expect(scan.getThumbnailMock).not.toHaveBeenCalled();
        expect(index.update).not.toHaveBeenCalled();
    });

    it('registers concept descriptions and reports matching semantic identifiers', async () => {
        const document = createDocument('shell-1', 'sm-1');
        const submodel = createSubmodel('sm-1');
        submodel.submodelElements = [
            {
                idShort: 'property',
                modelType: 'Property',
                semanticId: {
                    type: 'ExternalReference',
                    keys: [{ type: 'GlobalReference', value: 'semantic-1' }],
                },
                valueType: 'xs:string',
            } as aas.Property,
        ];
        const conceptDescription: aas.ConceptDescription = {
            id: 'semantic-1',
            idShort: 'cd-1',
            modelType: 'ConceptDescription',
        };
        scan.getDocumentsMock.mockResolvedValue(page([document]));
        scan.getSubmodelsMock.mockResolvedValue(page([submodel]));
        scan.getConceptDescriptionsMock.mockResolvedValue(page([conceptDescription]));

        await scan.scan(index, endpoint);

        expect(index.setSubmodelConceptDescriptionIds).toHaveBeenCalledWith('Endpoint', 'sm-1', ['semantic-1']);
    });

    it('reports open errors and always emits the end event', async () => {
        scan.openMock.mockRejectedValue(new Error('connection failed'));
        const start = vi.fn();
        const error = vi.fn();
        const end = vi.fn();
        scan.on('start', start);
        scan.on('error', error);
        scan.on('end', end);

        await scan.scan(index, endpoint);

        expect(start).toHaveBeenCalledWith(scan);
        expect(error.mock.calls).toHaveLength(1);
        expect(error.mock.calls[0][1]).toContain('connection failed');
        expect(scan.closeMock).toHaveBeenCalled();
        expect(end).toHaveBeenCalledWith(scan);
    });

    it('stops scanning when cancellation is requested', async () => {
        const document = createDocument('shell-1');
        scan.getDocumentsMock.mockResolvedValue(page([document]));

        void scan.controller.cancel();

        await scan.scan(index, endpoint);

        expect(index.insert).not.toHaveBeenCalled();
        expect(index.delete).not.toHaveBeenCalled();
        expect(scan.closeMock).toHaveBeenCalled();
    });
});

function emptyPage<T>(): PagedResult<T> {
    return { result: [], paging_metadata: {} };
}

function page<T>(result: T[]): PagedResult<T> {
    return { result, paging_metadata: {} };
}

function createDocument(idShort: string, submodelId?: string): AASDocument {
    const shell: aas.AssetAdministrationShell = {
        id: idShort,
        idShort,
        assetInformation: {
            assetKind: 'Instance',
        },
        modelType: 'AssetAdministrationShell',
        submodels: submodelId
            ? [
                  {
                      type: 'ModelReference',
                      keys: [{ type: 'Submodel', value: submodelId }],
                  },
              ]
            : undefined,
    };
    return {
        address: `/shell/${idShort}`,
        endpoint: 'Endpoint',
        id: `urn:${idShort}`,
        idShort,
        content: {
            assetAdministrationShells: [shell],
            submodels: [],
        },
    };
}

function createSubmodel(id: string, version = 'N/D'): aas.Submodel {
    return {
        id,
        idShort: id,
        modelType: 'Submodel',
        administration:
            version === 'N/D' ? undefined : { version: version.split('.')[0], revision: version.split('.')[1] },
    };
}
