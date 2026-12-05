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
import { AASDocument, AASEndpoint } from 'aas-core';

import { EndpointScanFactory } from './endpoint-scan-factory.js';
import { ScanController } from './scan-controller.js';
import { AAS_INDEX } from '../index/aas-index.js';
import { Request, Response } from './scan-protocols.js';

@singleton()
export class Scanner extends EventEmitter {
    private readonly logger = container.resolve(LOGGER);
    private readonly index = container.resolve(AAS_INDEX);
    private readonly factory = container.resolve(EndpointScanFactory);
    private readonly controller: ScanController = new ScanController();
    private endpoint = '';
    private start = 0;

    public async handle(req: Request): Promise<unknown> {
        switch (req.type) {
            case 'ping':
                return 'pong';
            case 'scan': {
                const endpoint = await this.index.getEndpoint(req.endpoint);
                this.scan(endpoint);
                return;
            }
            case 'cancel': {
                await this.cancel();
                return;
            }
        }
    }

    private async scan(endpoint: AASEndpoint): Promise<void> {
        const scanner = this.factory.create(endpoint, this.controller);
        try {
            scanner.on('update', this.postUpdate);
            scanner.on('remove', this.postDelete);
            scanner.on('add', this.postAdd);
            scanner.on('progress', this.postProgress);
            scanner.on('error', this.onError);
            this.logger.info(`Start scanning endpoint ${endpoint.name}.`);
            this.start = Date.now();
            this.postStart();
            await scanner.scan(this.index, endpoint);
            const duration = (Date.now() - this.start) / 1000;
            this.logger.info(`Finished scanning endpoint ${endpoint.name} in ${duration} s.`);
        } finally {
            this.controller.end();
            scanner.off('update', this.postUpdate);
            scanner.off('remove', this.postDelete);
            scanner.off('add', this.postAdd);
            scanner.off('progress', this.postProgress);
            scanner.off('error', this.onError);
            scanner.destroy();
            this.postEnd();
        }
    }

    private cancel(): Promise<void> {
        return this.controller.cancel();
    }

    private onError = (error: Error): void => {
        this.logger.error(error);
    };

    private postStart(): void {
        const data: Response = {
            type: 'event',
            event: {
                name: 'Start',
                args: {
                    endpoint: this.endpoint,
                    start: this.start,
                },
            },
        };

        this.emit('event', data);
    }

    private readonly postUpdate = (document: AASDocument): void => {
        const data: Response = {
            type: 'event',
            event: {
                name: 'Updated',
                args: {
                    endpoint: this.endpoint,
                    document: document,
                    start: this.start,
                },
            },
        };

        this.emit('event', data);
        this.logger.info(`Document ${document.idShort} (${document.id}) updated in endpoint ${this.endpoint}.`);
    };

    private readonly postDelete = (document: AASDocument): void => {
        const data: Response = {
            type: 'event',
            event: {
                name: 'Deleted',
                args: {
                    endpoint: this.endpoint,
                    document: document,
                    start: this.start,
                },
            },
        };

        this.emit('event', data);
        this.logger.info(`Document ${document.idShort} (${document.id}) removed from endpoint ${this.endpoint}.`);
    };

    private readonly postAdd = (document: AASDocument): void => {
        const data: Response = {
            type: 'event',
            event: {
                name: 'Added',
                args: {
                    endpoint: this.endpoint,
                    document: document,
                    start: this.start,
                },
            },
        };

        this.emit('event', data);
        this.logger.info(`Document ${document.idShort} (${document.id}) added to endpoint ${this.endpoint}.`);
    };

    private readonly postProgress = (progress: number, shellCount: number, submodelCount: number): void => {
        const data: Response = {
            type: 'event',
            event: {
                name: 'Progress',
                args: {
                    endpoint: this.endpoint,
                    shellCount: shellCount,
                    submodelCount: submodelCount,
                    progress: progress,
                    start: this.start,
                },
            },
        };

        this.emit('progress', data);
    };

    private postEnd(): void {
        const data: Response = {
            type: 'event',
            event: {
                name: 'End',
                args: {
                    endpoint: this.endpoint,
                    start: this.start,
                },
            },
        };

        this.emit('event', data);
    }
}
