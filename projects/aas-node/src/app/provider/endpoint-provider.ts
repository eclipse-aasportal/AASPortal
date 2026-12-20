/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton } from 'tsyringe';
import { AASEndpoint, UpdateIndexStatus } from 'aas-core';

import { EndpointClientFactory } from '../client/endpoint-client-factory.js';
import { AAS_INDEX } from '../index/aas-index.js';
import { SCAN_CLIENT } from '../scan/scan-client.js';
import { WsService } from '../ws-service.js';

@singleton()
export class EndpointProvider {
    private readonly clientFactory = container.resolve(EndpointClientFactory);
    private readonly index = container.resolve(AAS_INDEX);
    private readonly wsService = container.resolve(WsService);
    private readonly scanner = container.resolve(SCAN_CLIENT);

    /**
     * Gets the number of AAS endpoints.
     * @returns The number of AAS endpoints.
     */
    public getEndpointCount(): Promise<number> {
        return this.index.getEndpointCount();
    }

    /**
     * Gets all current available AAS endpoints.
     * @returns The AAS endpoints.
     */
    public getEndpoints(): Promise<AASEndpoint[]> {
        return this.index.getEndpoints();
    }

    /**
     * Gets the total number of AAS documents.
     * @returns The total number of AAS documents.
     */
    public getDocumentCount(): Promise<number> {
        return this.index.getDocumentCount();
    }

    /**
     * Gets the number of documents for the specified AAS endpoint.
     * @param name The AAS endpoint name.
     * @returns The number of documents for the specified AAS endpoint.
     */
    public async getEndpointDocumentCount(name: string): Promise<number> {
        return this.index.getDocumentCount(name);
    }

    /**
     * Adds a new endpoint.
     * @param endpoint The endpoint to add.
     */
    public async addEndpoint(endpoint: AASEndpoint): Promise<void> {
        await this.clientFactory.testAsync(endpoint, endpoint.headers);
        await this.index.insertEndpoint(endpoint);
        if (endpoint.schedule?.type === 'once' || endpoint.schedule?.type === 'every') {
            await this.scanner.startScan(endpoint.name);
        }

        this.wsService.broadcast({
            type: 'EndpointAdded',
            endpoint: endpoint,
        });
    }

    /**
     * Updates an existing endpoint.
     * @param endpoint The endpoint to update.
     */
    public async updateEndpoint(endpoint: AASEndpoint): Promise<void> {
        await this.index.updateEndpoint(endpoint);
        this.wsService.broadcast({
            type: 'EndpointUpdate',
            endpoint: endpoint,
        });
    }

    /**
     * Deletes the endpoint with the specified name.
     * @param endpointName The name of the endpoint to delete.
     */
    public async deleteEndpoint(endpointName: string): Promise<void> {
        const endpoint = await this.index.getEndpoint(endpointName);
        if (endpoint) {
            await this.index.deleteEndpoint(endpoint.name);
            this.wsService.broadcast({
                type: 'EndpointRemoved',
                endpoint: endpoint,
            });
        }
    }

    /**
     * Clears the AAS index.
     * @param endpoint The name of the endpoint to clear. If not specified, all endpoints are cleared.
     */
    public async clearIndex(endpoint?: string): Promise<void> {
        if (endpoint) {
            await this.index.clear(endpoint);
            this.wsService.broadcast({ type: 'Cleared', endpoint });
        } else {
            await this.index.clear();
            this.wsService.broadcast({ type: 'Cleared' });
        }
    }

    public getUpdateStatus(name: string): Promise<UpdateIndexStatus> {
        return this.scanner.getStatus(name);
    }

    public async startEndpointScan(name: string): Promise<void> {
        await this.scanner.startScan(name);
    }

    public async cancelEndpointScan(name: string): Promise<void> {
        await this.scanner.cancelScan(name);
    }
}
