/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { InjectionToken } from 'tsyringe';
import {
    AASCursor,
    AASDocument,
    AASDocumentId,
    AASEndpoint,
    AASPagedResult,
    PagedResult,
    aas,
    getAbbreviation,
} from 'aas-core';

/** Injection token. */
export const AAS_INDEX: InjectionToken<AASIndex> = Symbol('AAS_INDEX');

export type CommandName =
    | 'GetDocumentCount'
    | 'GetEndpoints'
    | 'GetEndpointCount'
    | 'GetEndpoint'
    | 'FindEndpoint'
    | 'InsertEndpoint'
    | 'UpdateEndpoint'
    | 'DeleteEndpoint'
    | 'GetDocuments'
    | 'GetEndpointDocuments'
    | 'Update'
    | 'Insert'
    | 'Create'
    | 'Find'
    | 'Get'
    | 'Delete'
    | 'Clear'
    | 'GetSubmodelConceptDescriptionIds'
    | 'SetSubmodelConceptDescriptionIds';

export interface AASDocumentRow extends AASDocument {
    submodels?: Record<string, string | null>;
}

export type AASDocumentColumn = keyof AASDocumentRow;

export type AASDocumentUpdate = Partial<Omit<AASDocumentRow, 'id' | 'endpoint'>>;

export type AASDocumentUpdateKey = keyof Omit<AASDocumentRow, 'id' | 'endpoint' | 'content'>;

/**
 * Represents an index of Asset Administration Shells.
 */
export interface AASIndex {
    /**
     * Gets the total number of AAS documents in the AAS index or an AAS endpoint with the specified name.
     * @param endpoint Optional the name of the AAS endpoint.
     * @returns The number of AAS documents.
     */
    getDocumentCount(endpoint?: string): Promise<number>;

    /**
     * Gets all registered AAS endpoints.
     * @returns An array of the registered AAS endpoints.
     */
    getEndpoints(): Promise<AASEndpoint[]>;

    /**
     * Gets the number of registered AAS endpoints.
     * @returns The number of registered AAS endpoints.
     */
    getEndpointCount(): Promise<number>;

    /**
     * Gets the `AASEndpoint` of the endpoint with the specified name.
     * @param name The name of the AAS endpoint.
     * @returns An `AASEndpoint` instance.
     */
    getEndpoint(name: string): Promise<AASEndpoint>;

    /**
     * Tries to get the `AASEndpoint` of the endpoint with the specified name.
     * @param name The name of the AAS endpoint.
     * @returns An `AASEndpoint` instance or `undefined`.
     */
    findEndpoint(name: string): Promise<AASEndpoint | undefined>;

    /**
     * Inserts a new AAS endpoint.
     * @param endpoint The AAS endpoint to add.
     */
    insertEndpoint(endpoint: AASEndpoint): Promise<void>;

    /**
     * Updates the data of an existing AAS endpoint.
     * @param endpoint The new AAS endpoint data.
     * @returns The old AAS endpoint data.
     */
    updateEndpoint(endpoint: AASEndpoint): Promise<AASEndpoint>;

    /**
     * Deletes an AAS endpoint with the specified name.
     * @param endpoint The name of the AAS endpoint to delete.
     * @returns `true` if the AAS endpoint was successfully deleted; otherwise `false`.
     */
    deleteEndpoint(endpoint: string): Promise<boolean>;

    /**
     * Gets a page of AAS documents.
     * @param cursor The cursor that specifies the page to get (first, previous, next, last).
     * @param endpoints A list of AAS endpoint names to filter the documents.
     * @param query An optional query expression.
     * @param language Optional the language.
     */
    getDocuments(cursor: AASCursor, endpoints?: string[], query?: string, language?: string): Promise<AASPagedResult>;

    /**
     * Gets the documents of the specified endpoint.
     * @param endpoint The name of the AAS endpoint.
     * @param cursor The cursor to get the next page or the first page if `cursor` is `undefined`.
     * @param limit The maximum number of items in the result.
     * @returns The next page.
     */
    getEndpointDocuments(
        endpoint: string,
        cursor: string | undefined,
        limit?: number,
    ): Promise<PagedResult<AASDocumentRow>>;

    /**
     * Updates an AAS document.
     * @param endpoint The AAS endpoint name.
     * @param id The AAS identifier.
     * @param document The updated AAS document.
     */
    update(endpoint: string, id: string, document: AASDocumentUpdate): Promise<void>;

    /**
     * Inserts a new AAS document.
     * @param document The AAS document to insert.
     */
    insert(document: AASDocument): Promise<void>;

    /**
     * Creates a new index for the specifiedAAS document.
     * @param endpoint The AAS endpoint name.
     * @param id The AAS identifier.
     * @param env The environment.
     */
    create(endpoint: string, id: string, env: aas.Environment): Promise<void>;

    /**
     * Finds and retrieves an AASDocument from the database based on the provided parameters.
     * @param endpoint - The AAS endpoint name (optional).
     * @param modelType - The model type to search for ('AssetAdministrationShell' or 'Asset').
     * @param id - Depending on the `modelType` the unique identifier of the Asset Administration Shell or the Asset.
     * @returns A promise that resolves to the found `AASDocument`, or `undefined` if no document is found.
     */
    get(
        endpoint: string | undefined,
        id: string,
        modelType?: 'AssetAdministrationShell' | 'Asset',
    ): Promise<AASDocumentRow | undefined>;

    /**
     * Select specific columns from an AAS document.
     * @param endpoint The AAS endpoint name.
     * @param id The AAS identifier.
     * @param columns The names of the columns to select.
     * @returns A partial AAS document row containing the requested columns.
     */
    select(endpoint: string, id: string, ...columns: AASDocumentColumn[]): Promise<Partial<AASDocumentRow>>;

    /**
     * Deletes the AAS with the specified identifier.
     * @param endpoint Optional the name of the AAS endpoint.
     * @param id The identifier of the AAS to delete.
     */
    delete(endpoint?: string, id?: string): Promise<boolean>;

    /**
     * Clears the content of the AAS index. If an endpoint is specified only the content that belongs to that endpoint
     * will be cleaned. If an AAS identifier is specified only the content that belongs to that AAS will be cleaned.
     * @param endpoint Optional the name of the AAS endpoint.
     * @param id Optional the AAS identifier.
     */
    clear(endpoint?: string, id?: string): Promise<void>;

    /**
     * Gets the available `ConceptDescription` identifiers for the specified submodel.
     * @param endpoint The name of the AAS endpoint.
     * @param id The identifier of the `Submodel`.
     * @returns A promise that resolves to an array of `ConceptDescription` identifiers.
     */
    getSubmodelConceptDescriptionIds(endpoint: string, id: string): Promise<string[]>;

    /**
     * Sets the `ConceptDescription` identifiers for the specified submodel.
     * @param endpoint The AAS endpoint name.
     * @param id The submodel identifier.
     * @param conceptDescriptionIds The array of concept description identifiers to set for the specified submodel.
     */
    setSubmodelConceptDescriptionIds(endpoint: string, id: string, conceptDescriptionIds: string[]): Promise<void>;
}

export function toAbbreviation(referable: aas.Referable): string {
    return getAbbreviation(referable.modelType)!.toLowerCase();
}

export function toDocumentId(document: AASDocument): AASDocumentId {
    return { endpoint: document.endpoint, id: document.id };
}

export function getSubmodelsColumnValue(document: AASDocument): string | null {
    let submodels: Record<string, string | null> | undefined;
    if (document.content?.submodels?.length) {
        submodels = {};
        for (const sm of document.content.submodels) {
            submodels[sm.id] = sm.administration?.version ?? null;
        }
    } else if (document.content?.assetAdministrationShells?.length) {
        submodels = {};
        for (const aas of document.content.assetAdministrationShells) {
            submodels[aas.id] = null;
        }
    }

    return submodels ? JSON.stringify(submodels) : null;
}

export function isIndexed(row: AASDocumentRow): boolean {
    if (!row.submodels) {
        return false;
    }

    return Object.values(row.submodels).every(value => value !== null);
}
