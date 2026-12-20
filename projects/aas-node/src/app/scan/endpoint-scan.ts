/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import EventEmitter from 'events';
import { nanoid } from 'nanoid';
import { rmSync } from 'node:fs';
import path from 'path/posix';
import { container, Disposable } from 'tsyringe';
import { aas, AASDocument, AASEndpoint, convertToString, getSemanticId, PagedResult, traverse } from 'aas-core';
import { Variable } from '../variable.js';
import { EndpointScanDatabase } from './endpoint-scan-database.js';
import { AASIndex } from '../index/aas-index.js';
import { ScanController } from './scan-controller.js';

export type EndpointScanEventMap = {
    start: [scan: EndpointScan];
    end: [scan: EndpointScan];
    error: [scan: EndpointScan, message: string];
    add: [scan: EndpointScan, document: AASDocument];
    update: [scan: EndpointScan, document: AASDocument];
    delete: [scan: EndpointScan, document: AASDocument];
    progress: [scan: EndpointScan, progress: number, shellCount: number, submodelCount: number];
};

/**
 * Defines an automate to scan an AAS endpoint for new, deleted or updated Asset Administration Shells.
 */
export abstract class EndpointScan extends EventEmitter<EndpointScanEventMap> implements Disposable {
    private readonly variable = container.resolve(Variable);
    private readonly scanDbFile = path.join(this.variable.CONTENT_ROOT, `endpoint-scan-${nanoid()}.db`);
    private readonly scanDb: EndpointScanDatabase;
    private readonly now = Date.now();
    private _start = 0;
    private shellCount = 0;
    private submodelCount = 0;
    private done = 0;
    private progress = 0;

    protected constructor(public readonly endpoint: AASEndpoint) {
        super();

        this.scanDb = new EndpointScanDatabase(this.scanDbFile);
    }

    public readonly controller = new ScanController();

    public get start(): number {
        return this._start;
    }

    /**
     * Gets all documents of the current endpoint.
     * @param index The AAS index.
     * @param endpoint The endpoint.
     */
    public async scan(index: AASIndex, endpoint: AASEndpoint): Promise<void> {
        this._start = Date.now();
        this.scanDb.clear();
        this.shellCount = this.submodelCount = 0;
        this.done = 0;
        this.progress = -1;

        try {
            this.emit('start', this);
            await this.open();
            await Promise.allSettled([
                this.scanForNewAndUpdatedShells(index, endpoint.name),
                this.scanConceptDescriptions(),
            ]);

            await Promise.allSettled([
                this.scanForDeletedShellsAndUpdateThumbnail(index, endpoint.name),
                this.createOrUpdateSearchIndex(index, endpoint.name),
            ]);
        } catch (error) {
            this.emit('error', this, `Scanning endpoint "${endpoint.name}" failed: ${convertToString(error)}`);
        } finally {
            try {
                await this.close();
            } finally {
                this.scanDb.close();
            }

            this.emit('end', this);
        }
    }

    public dispose(): void {
        this.scanDb.close();
        this.controller.end();
        rmSync(this.scanDbFile, { force: true });
    }

    /**
     * Opens the endpoint and prepares it for scanning.
     */
    protected abstract open(): Promise<void>;

    /**
     * Closes the endpoint and releases all resources.
     */
    protected abstract close(): Promise<void>;

    /**
     * Gets a page of documents from the endpoint.
     * @param cursor The cursor to get the next page of documents. If undefined, the first page will be returned.
     */
    protected abstract getDocuments(cursor: string | undefined): Promise<PagedResult<AASDocument>>;

    /**
     * Determines whether the document with the specified address exists in the endpoint.
     * @param address The address of the document in the endpoint.
     * @returns True if the document exists, false otherwise.
     */
    protected abstract hasDocument(address: string): Promise<boolean>;

    /**
     * Gets the thumbnail of the document with the specified address from the endpoint.
     * @param address The address of the document in the endpoint.
     * @returns The thumbnail of the document or undefined if the document has no thumbnail.
     */
    protected abstract getThumbnail(address: string): Promise<string | undefined>;

    /**
     * Gets a page of submodels from the endpoint.
     * @param cursor The cursor to get the next page of submodels. If undefined, the first page will be returned.
     * @returns A promise that resolves to a page of submodels.
     */
    protected abstract getSubmodels(cursor: string | undefined): Promise<PagedResult<aas.Submodel>>;

    /**
     * Gets a page of concept descriptions from the endpoint.
     * @param cursor The cursor to get the next page of concept descriptions. If undefined, the first page will be returned.
     * @returns A promise that resolves to a page of concept descriptions.
     */
    protected abstract getConceptDescriptions(cursor: string | undefined): Promise<PagedResult<aas.ConceptDescription>>;

    private registerSubmodels(submodelRefs: aas.Reference[], b: AASDocument): void {
        this.scanDb.registerSubmodels(submodelRefs, b.id);
    }

    private async scanForNewAndUpdatedShells(index: AASIndex, endpoint: string): Promise<void> {
        let cursor: string | undefined;
        do {
            const result = await this.getDocuments(cursor);
            for (const b of result.result) {
                if (this.controller.cancelRequested) {
                    break;
                }

                const a = await index.find(endpoint, 'AssetAdministrationShell', b.id);
                if (a === undefined) {
                    this.scanDb.setShellChanged(b.id, true);
                    await index.insert(b);
                    this.emit('add', this, b);
                } else {
                    if (a.idShort !== b.idShort || a.assetId !== b.assetId) {
                        await index.update(b.endpoint, b.id, {
                            idShort: b.idShort,
                            assetId: b.assetId,
                            thumbnail: a.thumbnail,
                        });
                        this.emit('update', this, b);
                    }

                    if (this.now - b.timestamp > this.variable.AAS_EXPIRES_IN) {
                        await index.clear(endpoint, b.id);
                        this.scanDb.setShellChanged(b.id, true);
                    } else {
                        this.scanDb.setShellChanged(b.id, false);
                    }
                }

                const shell = b.content?.assetAdministrationShells?.at(0);
                if (!shell || !shell.submodels) {
                    continue;
                }

                this.registerSubmodels(shell.submodels, b);
                this.submodelCount += shell.submodels.length;
                ++this.shellCount;
            }

            cursor = result.paging_metadata.cursor;
        } while (cursor && !this.controller.cancelRequested);
    }

    private async scanForDeletedShellsAndUpdateThumbnail(index: AASIndex, endpoint: string): Promise<void> {
        let cursor: string | undefined;
        do {
            const result = await index.getEndpointDocuments(endpoint, cursor);
            for (const document of result.result) {
                if (this.controller.cancelRequested) {
                    return;
                }

                this.computeProgress();

                if (!this.scanDb.hasShell(document.id) && !(await this.hasDocument(document.address))) {
                    await index.delete(endpoint, document.id);
                    this.emit('delete', this, document);
                } else {
                    const expired = this.now - document.timestamp > this.variable.AAS_EXPIRES_IN;
                    if (!document.thumbnail || expired) {
                        const thumbnail = await this.getThumbnail(document.address);
                        if (thumbnail) {
                            await index.update(document.endpoint, document.id, { thumbnail, timestamp: this.now });
                            this.emit('update', this, document);
                        }
                    }
                }

                ++this.done;
            }

            cursor = result.paging_metadata.cursor;
        } while (cursor && !this.controller.cancelRequested);
    }

    private async scanConceptDescriptions(): Promise<void> {
        let cursor: string | undefined;
        do {
            const result = await this.getConceptDescriptions(cursor);
            for (const conceptDescription of result.result) {
                if (this.controller.cancelRequested) {
                    return;
                }

                this.scanDb.registerConceptDescription(conceptDescription);
            }

            cursor = result.paging_metadata.cursor;
        } while (cursor && !this.controller.cancelRequested);
    }

    private async createOrUpdateSearchIndex(index: AASIndex, endpoint: string): Promise<void> {
        let cursor: string | undefined;
        do {
            const result = await this.getSubmodels(cursor);
            for (const submodel of result.result) {
                if (this.controller.cancelRequested) {
                    return;
                }

                this.computeProgress();

                const shellIds = this.scanDb.getSubmodelShellIds(submodel.id);
                if (shellIds.length === 0) {
                    continue;
                }

                for (const shellId of shellIds) {
                    if (this.controller.cancelRequested) {
                        return;
                    }

                    if (this.scanDb.isShellChanged(shellId)) {
                        await index.create(endpoint, shellId, { submodels: [submodel] });
                    }
                }

                await index.setSubmodelConceptDescriptionIds(
                    endpoint,
                    submodel.id,
                    this.getConceptDescriptionIds(submodel),
                );

                ++this.done;
            }

            cursor = result.paging_metadata.cursor;
        } while (cursor && !this.controller.cancelRequested);
    }

    private computeProgress(): void {
        const value = Math.min(Math.trunc((this.done / (this.shellCount + this.submodelCount)) * 100), 100);
        if (value !== this.progress) {
            this.progress = value;
            this.emit('progress', this, this.progress, this.shellCount, this.submodelCount);
        }
    }

    private getConceptDescriptionIds(submodel: aas.Submodel): string[] {
        const map = new Map<string, boolean>();
        for (const referable of traverse(submodel)) {
            const semanticId = getSemanticId(referable);
            if (!semanticId || map.has(semanticId)) {
                continue;
            }

            map.set(semanticId, this.scanDb.hasConceptDescription(semanticId));
        }

        return Array.from(map)
            .filter(([, value]) => value)
            .map(([key]) => key);
    }
}
