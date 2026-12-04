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
import { LOGGER, Logger } from 'aas-package';

import { EndpointClientFactory } from '../client/endpoint-client-factory.js';
import { createSpyObj } from '../../test/mocks.js';
import { EndpointProvider } from './endpoint-provider.js';
import { Variable } from '../variable.js';
import { AASIndex } from '../index/aas-index.js';
import { container } from 'tsyringe';
import { AAS_INDEX } from '../index/aas-index.js';
import { WSNode } from '../ws-node.js';

describe('EndpointController', () => {
    let provider: EndpointProvider;
    let index: Mocked<AASIndex>;
    let logger: Mocked<Logger>;
    let clientFactory: Mocked<EndpointClientFactory>;
    let variable: Mocked<Variable>;
    let socket: Mocked<WSNode>;

    const endpoint: AASEndpoint = {
        name: 'Samples',
        url: 'file:///assets/samples',
        type: 'FileSystem',
    };

    beforeEach(async () => {
        vi.useFakeTimers();

        logger = createSpyObj<Logger>(['info', 'error']);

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

        variable = createSpyObj<Variable>([], {
            ENDPOINTS: [],
            SCAN_ENDPOINT_TIMEOUT: 1000,
        });

        socket = createSpyObj<WSNode>(['notify', 'send', 'on']);

        container.clearInstances();
        container.registerInstance(Variable, variable);
        container.registerInstance(LOGGER, logger);
        container.registerInstance(EndpointClientFactory, clientFactory);
        container.registerInstance(AAS_INDEX, index);
        container.registerSingleton(EndpointProvider);
        container.registerInstance(WSNode, socket);

        provider = container.resolve(EndpointProvider);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.resetAllMocks();
        vi.clearAllMocks();
    });

    describe('getEndpointCount', () => {
        it('returns the number of endpoints', async () => {
            index.getEndpoints.mockResolvedValue([endpoint]);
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
            expect(socket.send).toHaveBeenCalledWith({
                type: 'EndpointAdded',
                endpoint: configuredEndpoint,
            });

            vi.runOnlyPendingTimers();
        });
    });

    describe('updateEndpoint', () => {
        it('clears endpoint content when schedule changed to disabled', async () => {
            const oldEndpoint: AASEndpoint = {
                ...endpoint,
                schedule: { type: 'every', values: [1000] },
            };

            const disabledEndpoint: AASEndpoint = {
                ...endpoint,
                schedule: { type: 'disabled' },
            };

            index.updateEndpoint.mockResolvedValue(oldEndpoint);
            await provider.updateEndpoint(disabledEndpoint);
            vi.runOnlyPendingTimers();
        });
    });

    describe('deleteEndpoint', () => {
        it('removes endpoint, clears task and sends notification', async () => {
            index.getEndpoint.mockResolvedValue(endpoint);
            index.deleteEndpoint.mockResolvedValue(true);

            await provider.deleteEndpoint(endpoint.name);

            expect(index.deleteEndpoint).toHaveBeenCalledWith(endpoint.name);
            expect(socket.send).toHaveBeenCalledWith({
                type: 'EndpointRemoved',
                endpoint,
            });
        });
    });

    describe('clear', () => {
        it('clears all endpoints when no endpoint name is provided', async () => {
            await provider.clearIndex();

            expect(index.clear).toHaveBeenCalled();
            expect(socket.send).toHaveBeenCalledWith({
                type: 'Cleared',
            });
        });

        it('clears a specific endpoint when an endpoint name is provided', async () => {
            await provider.clearIndex(endpoint.name);

            expect(index.clear).toHaveBeenCalledWith(endpoint.name);
            expect(socket.send).toHaveBeenCalledWith({
                type: 'Cleared',
                endpoint: endpoint.name,
            });
        });
    });
});
