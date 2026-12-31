/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { describe, beforeEach, afterEach, it, expect, Mocked, vi } from 'vitest';
import { AASEndpoint } from 'aas-core';

import { EndpointClientFactory } from '../client/endpoint-client-factory.js';
import { createSpyObj } from '../../test/mocks.js';
import { EndpointProvider } from './endpoint-provider.js';
import { AASIndex } from '../index/aas-index.js';
import { container } from 'tsyringe';
import { AAS_INDEX } from '../index/aas-index.js';
import { ScanClient, SCAN_CLIENT } from '../scan/scan-client.js';
import { WsService } from '../ws-service.js';

describe('EndpointController', () => {
    let provider: EndpointProvider;
    let index: Mocked<AASIndex>;
    let clientFactory: Mocked<EndpointClientFactory>;
    let wsService: Mocked<WsService>;
    let scanner: Mocked<ScanClient>;

    const endpoint: AASEndpoint = {
        name: 'Samples',
        url: 'file:///assets/samples',
        type: 'FileSystem',
    };

    beforeEach(async () => {
        clientFactory = createSpyObj<EndpointClientFactory>(['create', 'testAsync']);
        clientFactory.testAsync.mockResolvedValue();

        index = createSpyObj<AASIndex>([
            'insertEndpoint',
            'updateEndpoint',
            'clear',
            'getEndpoint',
            'findEndpoint',
            'getEndpoints',
            'getEndpointCount',
            'getDocumentCount',
            'deleteEndpoint',
        ]);

        index.clear.mockResolvedValue();
        index.getEndpoints.mockResolvedValue([]);
        index.getEndpointCount.mockResolvedValue(1);

        wsService = createSpyObj<WsService>(['broadcast']);
        scanner = createSpyObj<ScanClient>(['ping', 'startScan', 'cancelScan', 'dispose']);
        scanner.startScan.mockResolvedValue();

        container.clearInstances();
        container.registerInstance(EndpointClientFactory, clientFactory);
        container.registerInstance(AAS_INDEX, index);
        container.registerSingleton(EndpointProvider);
        container.registerInstance(WsService, wsService);
        container.registerInstance(SCAN_CLIENT, scanner);

        provider = container.resolve(EndpointProvider);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetAllMocks();
        vi.clearAllMocks();
    });

    describe('getEndpointCount', () => {
        it('returns the number of endpoints', async () => {
            index.getEndpointCount.mockResolvedValue(1);
            const count = await provider.getEndpointCount();
            expect(count).toBe(1);
        });
    });

    describe('getEndpoints', () => {
        it('returns all current available endpoints', async () => {
            index.getEndpoints.mockResolvedValue([endpoint]);
            const endpoints = await provider.getEndpoints();
            expect(endpoints).toEqual([endpoint]);
        });
    });

    describe('getDocumentCount', () => {
        it('returns the total number of AAS documents', async () => {
            index.getDocumentCount.mockResolvedValue(5);
            const count = await provider.getDocumentCount();
            expect(count).toBe(5);
        });
    });

    describe('getEndpointDocumentCount', () => {
        it('returns the number of documents for the specified AAS endpoint', async () => {
            index.getDocumentCount.mockResolvedValue(3);
            const count = await provider.getEndpointDocumentCount('endpointName');
            expect(count).toBe(3);
        });
    });

    describe('addEndpoint', () => {
        it('adds endpoint and schedules scan for non-manual endpoints', async () => {
            const configuredEndpoint: AASEndpoint = {
                ...endpoint,
                schedule: { type: 'every', values: [2000] },
            };

            await provider.addEndpoint(configuredEndpoint);

            expect(clientFactory.testAsync).toHaveBeenCalledWith(configuredEndpoint, undefined);
            expect(index.insertEndpoint).toHaveBeenCalledWith(configuredEndpoint);
            expect(wsService.broadcast).toHaveBeenCalledWith({
                type: 'EndpointAdded',
                endpoint: configuredEndpoint,
            });

            expect(scanner.startScan).toHaveBeenCalledWith(configuredEndpoint.name);
        });

        it('does not schedule a manual endpoint', async () => {
            await provider.addEndpoint(endpoint);

            expect(scanner.startScan).not.toHaveBeenCalled();
        });
    });

    describe('updateEndpoint', () => {
        it('updates endpoint and sends notification', async () => {
            const disabledEndpoint: AASEndpoint = {
                ...endpoint,
                schedule: { type: 'disabled' },
            };

            await provider.updateEndpoint(disabledEndpoint);

            expect(index.updateEndpoint).toHaveBeenCalledWith(disabledEndpoint);
            expect(wsService.broadcast).toHaveBeenCalledWith({
                type: 'EndpointUpdate',
                endpoint: disabledEndpoint,
            });
            expect(index.clear).not.toHaveBeenCalled();
        });
    });

    describe('deleteEndpoint', () => {
        it('removes endpoint, clears task and sends notification', async () => {
            index.getEndpoint.mockResolvedValue(endpoint);
            index.deleteEndpoint.mockResolvedValue(true);

            await provider.deleteEndpoint(endpoint.name);

            expect(index.deleteEndpoint).toHaveBeenCalledWith(endpoint.name);
            expect(wsService.broadcast).toHaveBeenCalledWith({
                type: 'EndpointRemoved',
                endpoint,
            });
        });
    });

    describe('clear', () => {
        it('clears all endpoints when no endpoint name is provided', async () => {
            await provider.clearIndex();

            expect(index.clear).toHaveBeenCalled();
            expect(wsService.broadcast).toHaveBeenCalledWith({
                type: 'Cleared',
            });
        });

        it('clears a specific endpoint when an endpoint name is provided', async () => {
            await provider.clearIndex(endpoint.name);

            expect(index.clear).toHaveBeenCalledWith(endpoint.name);
            expect(wsService.broadcast).toHaveBeenCalledWith({
                type: 'Cleared',
                endpoint: endpoint.name,
            });
        });
    });
});
