/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton } from 'tsyringe';
import EventEmitter from 'events';
import { LOGGER } from 'aas-package';
import { AASDocument, AASEndpoint, UpdateIndexStatus } from 'aas-core';

import { EndpointScanFactory } from './endpoint-scan-factory.js';
import { AAS_INDEX } from '../index/aas-index.js';
import { Request, Response, ScannerEventMap } from './scan-protocols.js';
import { EndpointScan } from './endpoint-scan.js';

@singleton()
export class Scanner extends EventEmitter<ScannerEventMap> {
    private readonly logger = container.resolve(LOGGER);
    private readonly index = container.resolve(AAS_INDEX);
    private readonly factory = container.resolve(EndpointScanFactory);
    private readonly jobs = new Map<string, EndpointScan>();
    private readonly timeouts = new Map<string, NodeJS.Timeout>();

    public constructor() {
        super();

        this.index.getEndpoints().then(endpoints => {
            for (const endpoint of endpoints) {
                if (endpoint.schedule?.type === 'every') {
                    
                }
            }
        });
    }

    public async handle(req: Request): Promise<unknown> {
        switch (req.type) {
            case 'ping':
                return 'pong';
            case 'scan': {
                if (this.jobs.has(req.endpoint)) {
                    return;
                }

                const endpoint = await this.index.getEndpoint(req.endpoint);
                this.scan(endpoint);
                return;
            }
            case 'cancel': {
                await this.cancel(req.endpoint);
                return;
            }
            case 'getStatus':
                return this.getStatus(req.endpoint);
        }
    }

    private scan(endpoint: AASEndpoint): Promise<void> {
        const scan = this.factory.create(endpoint);
        this.jobs.set(endpoint.name, scan);
        scan.on('start', this.postStart);
        scan.on('update', this.postUpdate);
        scan.on('delete', this.postDelete);
        scan.on('add', this.postAdd);
        scan.on('progress', this.postProgress);
        scan.on('error', this.onError);
        scan.on('end', this.postEnd);
        return scan.scan(this.index, endpoint).finally(() => {
            scan.off('start', this.postStart);
            scan.off('update', this.postUpdate);
            scan.off('delete', this.postDelete);
            scan.off('add', this.postAdd);
            scan.off('progress', this.postProgress);
            scan.off('error', this.onError);
            scan.off('end', this.postEnd);
            scan.dispose();
            this.jobs.delete(endpoint.name);
        });
    }

    private async cancel(endpoint: string): Promise<void> {
        const job = this.jobs.get(endpoint);
        if (!job) {
            return;
        }

        await job.controller.cancel();
    }

    private getStatus(endpoint: string): UpdateIndexStatus {
        const scan = this.jobs.get(endpoint);
        if (!scan) {
            return { name: endpoint, status: 'idle' };
        }

        return { name: endpoint, status: 'scanning', start: scan.start };
    }

    private readonly onError = (_scan: EndpointScan, message: string): void => {
        this.logger.error(message);
    };

    private readonly postStart = (scan: EndpointScan): void => {
        const data: Response = {
            type: 'event',
            event: {
                type: 'Start',
                endpoint: scan.endpoint.name,
                start: scan.start,
            },
        };

        this.emit('event', data);
        this.logger.info(`Started scanning endpoint ${scan.endpoint.name}.`);
    };

    private readonly postUpdate = (scan: EndpointScan, document: AASDocument): void => {
        const data: Response = {
            type: 'event',
            event: {
                type: 'Updated',
                document: document,
                start: scan.start,
            },
        };

        this.emit('event', data);
        this.logger.info(`Document ${document.idShort} (${document.id}) updated in endpoint ${scan.endpoint.name}.`);
    };

    private readonly postDelete = (scan: EndpointScan, document: AASDocument): void => {
        const data: Response = {
            type: 'event',
            event: {
                type: 'Deleted',
                document: document,
                start: scan.start,
            },
        };

        this.emit('event', data);
        this.logger.info(`Document ${document.idShort} (${document.id}) removed from endpoint ${scan.endpoint.name}.`);
    };

    private readonly postAdd = (scan: EndpointScan, document: AASDocument): void => {
        const data: Response = {
            type: 'event',
            event: {
                type: 'Added',
                document: document,
                start: scan.start,
            },
        };

        this.emit('event', data);
        this.logger.info(`Document ${document.idShort} (${document.id}) added to endpoint ${scan.endpoint.name}.`);
    };

    private readonly postProgress = (
        scan: EndpointScan,
        progress: number,
        shellCount: number,
        submodelCount: number,
    ): void => {
        const data: Response = {
            type: 'event',
            event: {
                type: 'Progress',
                endpoint: scan.endpoint.name,
                shellCount: shellCount,
                submodelCount: submodelCount,
                progress: progress,
                start: scan.start,
            },
        };

        this.emit('event', data);
    };

    private readonly postEnd = (scan: EndpointScan): void => {
        const data: Response = {
            type: 'event',
            event: {
                type: 'End',
                endpoint: scan.endpoint.name,
                start: scan.start,
            },
        };

        this.emit('event', data);
        const duration = (Date.now() - scan.start) / 1000;
        this.logger.info(`Finished scanning endpoint ${scan.endpoint.name} in ${duration} s.`);
    };
}
