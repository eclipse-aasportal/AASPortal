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
import { ADDED, EndpointScanDatabase, ShellState, UNCHANGED, UPDATED } from './endpoint-scan-database.js';
import { AASDocumentRow, AASDocumentUpdate, AASIndex } from '../index/aas-index.js';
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
                this.createOrUpdateIndex(index, endpoint.name),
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

    private async scanForNewAndUpdatedShells(index: AASIndex, endpoint: string): Promise<void> {
        let cursor: string | undefined;
        do {
            const result = await this.getDocuments(cursor);
            for (const a of result.result) {
                if (this.controller.cancelRequested) {
                    break;
                }

                const shell = a.content?.assetAdministrationShells?.at(0);
                if (!shell) {
                    continue;
                }

                const b = await index.get(endpoint, a.id);
                let state: ShellState = UNCHANGED;
                if (b === undefined) {
                    await index.insert(a);
                    state = ADDED;
                    this.emit('add', this, a);
                } else {
                    const update = this.getUpdate(a, b);
                    if (update) {
                        await index.update(a.endpoint, a.id, update);
                        state = UPDATED;
                        this.emit('update', this, a);
                    }
                }

                this.scanDb.registerShell(shell.id, state);
                if (shell.submodels && shell.submodels.length > 0) {
                    this.registerSubmodels(shell.submodels, shell.id, b);
                    this.submodelCount += shell.submodels.length;
                }

                ++this.shellCount;
            }

            cursor = result.paging_metadata.cursor;
        } while (cursor && !this.controller.cancelRequested);
    }

    private registerSubmodels(submodels: aas.Reference[], id: string, row?: AASDocumentRow): void {
        const b = row?.submodels ?? {};
        const a: Record<string, string | null> = {};
        for (const ref of submodels) {
            const id = ref.keys[0].value;
            a[id] = id in b ? b[id] : null;
        }

        this.scanDb.registerSubmodels(a, id);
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
                    if (!document.thumbnail) {
                        const thumbnail = await this.getThumbnail(document.address);
                        if (thumbnail) {
                            await index.update(document.endpoint, document.id, { thumbnail });
                            this.emit('update', this, document);
                        }
                    }
                }

                ++this.done;
            }

            cursor = result.paging_metadata.cursor;
        } while (cursor && !this.controller.cancelRequested);
    }

    private async createOrUpdateIndex(index: AASIndex, endpoint: string): Promise<void> {
        let cursor: string | undefined;
        do {
            const result = await this.getSubmodels(cursor);
            for (const submodel of result.result) {
                if (this.controller.cancelRequested) {
                    return;
                }

                this.computeProgress();

                const submodelInfo = this.scanDb.getSubmodel(submodel.id);
                if (!submodelInfo) {
                    continue;
                }

                for (const shellId of submodelInfo.shellIds) {
                    if (this.controller.cancelRequested) {
                        return;
                    }

                    const shellInfo = this.scanDb.getShell(shellId);
                    if (!shellInfo) {
                        continue;
                    }

                    const version = this.getVersion(submodel);
                    if (shellInfo.state === ADDED || shellInfo.state !== UPDATED || version !== submodelInfo.version) {
                        if (!shellInfo.cleared) {
                            await index.clear(endpoint, shellId);
                            this.scanDb.setShellIndexCleared(shellId);
                        }

                        await index.create(endpoint, shellId, { submodels: [submodel] });
                        let { submodels } = await index.select(endpoint, shellId, 'submodels');
                        submodels = submodels ?? {};
                        submodels[submodel.id] = version;
                        await index.update(endpoint, shellId, { submodels });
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

    private getUpdate(a: AASDocument, b: AASDocumentRow): AASDocumentUpdate | undefined {
        let changed = false;
        const update: AASDocumentUpdate = {};
        if (b.idShort !== a.idShort) {
            update.idShort = a.idShort;
            changed = true;
        }

        if (b.assetId !== a.assetId) {
            update.assetId = a.assetId;
            changed = true;
        }

        if (b.version !== a.version) {
            update.version = a.version;
            changed = true;
        }

        const submodels = a.content?.assetAdministrationShells?.at(0)?.submodels;
        if (submodels) {
            const bb = b.submodels ?? {};
            changed = Object.keys(bb).length !== submodels.length;
            const aa: Record<string, string | null> = {};
            for (const ref of submodels) {
                const id = ref.keys[0].value;
                if (id in bb) {
                    aa[id] = bb[id];
                } else {
                    aa[id] = null;
                    changed = true;
                }
            }

            changed = true;
            update.submodels = aa;
        }

        return changed ? update : undefined;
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

    private getVersion(identifiable: aas.Identifiable): string {
        const version = identifiable.administration?.version;
        const revision = identifiable.administration?.revision;
        if (version && revision) {
            return `${version}.${revision}`;
        }

        return version ?? revision ?? 'N/D';
    }
}
