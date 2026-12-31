/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { container } from 'tsyringe';
import { beforeEach, describe, expect, it, Mocked, vi } from 'vitest';
import { LOGGER, Logger } from 'aas-package';
import { Scanner } from './scanner.js';
import { createSpyObj } from '../../test/mocks.js';
import { AAS_INDEX, AASIndex } from '../index/aas-index.js';
import { EndpointScan } from './endpoint-scan.js';
import { EndpointScanFactory } from './endpoint-scan-factory.js';

describe('Scanner', () => {
    let scanner: Scanner;
    let index: Mocked<AASIndex>;
    let factory: Mocked<EndpointScanFactory>;

    beforeEach(() => {
        index = createSpyObj<AASIndex>(['getEndpoint', 'getEndpoints']);
        index.getEndpoints.mockResolvedValue([]);
        factory = createSpyObj<EndpointScanFactory>(['create']);

        container.clearInstances();
        container.registerInstance(LOGGER, createSpyObj<Logger>(['error', 'warning', 'info']));
        container.registerInstance(EndpointScanFactory, factory);
        container.registerInstance(AAS_INDEX, index);
        container.registerSingleton(Scanner);

        scanner = container.resolve(Scanner);
    });

    it('should be created', () => {
        expect(scanner).toBeInstanceOf(Scanner);
    });

    describe('handle', () => {
        it('handles a ping', async () => {
            await expect(
                scanner.handle({
                    type: 'ping',
                    id: 1,
                }),
            ).resolves.toEqual('pong');
        });

        it('handles a scan request', async () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose']);
            scan.scan.mockResolvedValue(void 0);
            factory.create.mockReturnValue(scan);
            index.getEndpoint.mockResolvedValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            await expect(
                scanner.handle({
                    type: 'scan',
                    endpoint: 'endpoint1',
                    id: 1,
                }),
            ).resolves.toEqual(void 0);

            expect(scan.scan).toHaveBeenCalledWith(index, {
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            expect(scan.on).toHaveBeenCalledWith('start', expect.any(Function));
            expect(scan.on).toHaveBeenCalledWith('update', expect.any(Function));
            expect(scan.on).toHaveBeenCalledWith('delete', expect.any(Function));
            expect(scan.on).toHaveBeenCalledWith('add', expect.any(Function));
            expect(scan.on).toHaveBeenCalledWith('progress', expect.any(Function));
            expect(scan.on).toHaveBeenCalledWith('error', expect.any(Function));
            expect(scan.on).toHaveBeenCalledWith('end', expect.any(Function));

            expect(scan.off).toHaveBeenCalledWith('start', expect.any(Function));
            expect(scan.off).toHaveBeenCalledWith('update', expect.any(Function));
            expect(scan.off).toHaveBeenCalledWith('delete', expect.any(Function));
            expect(scan.off).toHaveBeenCalledWith('add', expect.any(Function));
            expect(scan.off).toHaveBeenCalledWith('progress', expect.any(Function));
            expect(scan.off).toHaveBeenCalledWith('error', expect.any(Function));
            expect(scan.off).toHaveBeenCalledWith('end', expect.any(Function));
            expect(scan.dispose).toHaveBeenCalled();
        });

        it('handles a cancel', async () => {
            await expect(
                scanner.handle({
                    type: 'cancel',
                    endpoint: 'endpoint1',
                    id: 1,
                }),
            ).resolves.toEqual(void 0);
        });

        it('handles a getStatus request', async () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose'], { start: Date.now() });
            scanner['jobs'].set('endpoint1', scan);

            await expect(
                scanner.handle({
                    type: 'getStatus',
                    endpoint: 'endpoint1',
                    id: 1,
                }),
            ).resolves.toEqual({
                name: 'endpoint1',
                status: 'scanning',
                start: scan.start,
            });
        });
    });

    describe('emit', () => {
        it('emits an Added event', () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose', 'endpoint']);
            vi.spyOn(scan, 'endpoint', 'get').mockReturnValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            const document = {
                address: 'address1',
                idShort: 'aas1',
                version: '1.0',
                id: 'id1',
                endpoint: 'endpoint1',
            };

            vi.spyOn(scanner, 'emit').mockReturnValue(true);
            scanner['postAdd'](scan, document);

            expect(scanner.emit).toHaveBeenCalledWith('event', {
                type: 'event',
                event: {
                    type: 'Added',
                    document,
                },
            });
        });

        it('emits a Deleted event', () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose', 'endpoint']);
            vi.spyOn(scan, 'endpoint', 'get').mockReturnValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            const document = {
                address: 'address1',
                idShort: 'aas1',
                version: '1.0',
                id: 'id1',
                endpoint: 'endpoint1',
            };

            vi.spyOn(scanner, 'emit').mockReturnValue(true);
            scanner['postDelete'](scan, document);

            expect(scanner.emit).toHaveBeenCalledWith('event', {
                type: 'event',
                event: {
                    type: 'Deleted',
                    document,
                },
            });
        });

        it('emits an Updated event', () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose', 'endpoint']);
            vi.spyOn(scan, 'endpoint', 'get').mockReturnValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            const document = {
                address: 'address1',
                idShort: 'aas1',
                version: '1.0',
                id: 'id1',
                endpoint: 'endpoint1',
            };

            vi.spyOn(scanner, 'emit').mockReturnValue(true);
            scanner['postUpdate'](scan, document);

            expect(scanner.emit).toHaveBeenCalledWith('event', {
                type: 'event',
                event: {
                    type: 'Updated',
                    document,
                },
            });
        });

        it('emits a Progress event', () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose', 'endpoint']);
            vi.spyOn(scan, 'endpoint', 'get').mockReturnValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            vi.spyOn(scanner, 'emit').mockReturnValue(true);
            scanner['postProgress'](scan, 1, 2, 3);

            expect(scanner.emit).toHaveBeenCalledWith('event', {
                type: 'event',
                event: {
                    type: 'Progress',
                    endpoint: 'endpoint1',
                    progress: 1,
                    shellCount: 2,
                    submodelCount: 3,
                },
            });
        });

        it('emits a Start event', () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose', 'endpoint']);
            vi.spyOn(scan, 'endpoint', 'get').mockReturnValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            vi.spyOn(scanner, 'emit').mockReturnValue(true);
            scanner['postStart'](scan);

            expect(scanner.emit).toHaveBeenCalledWith('event', {
                type: 'event',
                event: {
                    type: 'Start',
                    endpoint: 'endpoint1',
                },
            });
        });

        it('emits an End event', () => {
            const scan = createSpyObj<EndpointScan>(['scan', 'on', 'off', 'dispose', 'endpoint']);
            vi.spyOn(scan, 'endpoint', 'get').mockReturnValue({
                name: 'endpoint1',
                type: 'FileSystem',
                url: 'a/b/c',
            });

            vi.spyOn(scanner, 'emit').mockReturnValue(true);
            scanner['postEnd'](scan);

            expect(scanner.emit).toHaveBeenCalledWith('event', {
                type: 'event',
                event: {
                    type: 'End',
                    endpoint: 'endpoint1',
                },
            });
        });
    });
});
