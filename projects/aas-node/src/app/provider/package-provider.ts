/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton } from 'tsyringe';
import fs from 'fs';
import path from 'path';

import { EndpointClientFactory } from '../client/endpoint-client-factory.js';
import { AAS_INDEX } from '../index/aas-index.js';
import { ApplicationError } from 'aas-core';

@singleton()
export class PackageProvider {
    private readonly clientFactory = container.resolve(EndpointClientFactory);
    private readonly index = container.resolve(AAS_INDEX);

    /**
     * Downloads an AASX package.
     * @param endpointName The endpoint name.
     * @param id The AAS identifier.
     * @param headers The authentication header.
     * @returns A readable stream.
     */
    public async getPackage(
        endpointName: string,
        id: string,
        headers?: Record<string, string>,
    ): Promise<NodeJS.ReadableStream> {
        const endpoint = await this.index.getEndpoint(endpointName);
        const { address } = await this.index.select(endpointName, id, 'address');
        if (!address) {
            throw new ApplicationError('AAS_NOT_FOUND', { endpoint: endpointName, id }, 404);
        }

        const client = this.clientFactory.create(endpoint, headers);
        try {
            await client.open();
            return await client.getPackage(id, address);
        } finally {
            await client.close();
        }
    }

    /**
     * Inserts an AASX package file into the AAS endpoint identified by the given name.
     * @param name The name of the AAS endpoint to which the package should be uploaded.
     * @param file The file object provided by Express/Multer containing the package data to insert.
     * @param headers The authentication header.
     * @returns A promise that resolves when the insert operation completes successfully.
     */
    public async insertPackages(
        name: string,
        file: Express.Multer.File,
        headers?: Record<string, string>,
    ): Promise<void> {
        const endpoint = await this.index.getEndpoint(name);
        const client = this.clientFactory.create(endpoint, headers);
        try {
            await client.open();
            const aasxFile = path.join(path.dirname(file.path), file.originalname);
            if (fs.existsSync(aasxFile)) {
                await fs.promises.unlink(aasxFile);
            }

            await fs.promises.rename(file.path, aasxFile);
            await client.insertPackage(aasxFile);
            const address = await client.determineAddress(aasxFile);
            if (address) {
                const document = await client.getDocument(address);
                await this.index.insert(document);
            }
        } finally {
            await client.close();
        }
    }

    /**
     * Deletes an AASX package from an endpoint.
     * @param endpointName The endpoint name.
     * @param id The AAS identification.
     * @param headers The authentication header.
     */
    public async deletePackage(endpointName: string, id: string, headers?: Record<string, string>): Promise<void> {
        const endpoint = await this.index.getEndpoint(endpointName);
        const { address } = await this.index.select(endpointName, id, 'address');
        if (address) {
            const client = this.clientFactory.create(endpoint, headers);
            try {
                await client.deletePackage(id, address);
                await this.index.delete(endpointName, id);
            } finally {
                await client.close();
            }
        }
    }
}
