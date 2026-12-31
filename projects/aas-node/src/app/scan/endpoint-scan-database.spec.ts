/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aas } from 'aas-core';
import { ADDED, EndpointScanDatabase, UNCHANGED, UPDATED } from './endpoint-scan-database.js';

describe('EndpointScanDatabase', () => {
    let db: EndpointScanDatabase;

    beforeEach(() => {
        db = new EndpointScanDatabase();
    });

    afterEach(() => {
        db?.close();
    });

    it('should create a database', () => {
        expect(db).toBeInstanceOf(EndpointScanDatabase);
    });

    it('should track whether a shell was scanned and whether it changed', () => {
        expect(db.hasShell('shell-1')).toBe(false);
        expect(db.isShellIndexCleared('shell-1')).toBe(false);
        expect(db.getShell('shell-1')).toBeUndefined();

        db.registerShell('shell-1', ADDED);

        expect(db.hasShell('shell-1')).toBe(true);
        expect(db.isShellIndexCleared('shell-1')).toBe(false);
        expect(db.getShell('shell-1')).toEqual({ state: ADDED, cleared: false });

        db.setShellIndexCleared('shell-1');

        expect(db.isShellIndexCleared('shell-1')).toBe(true);
        expect(db.getShell('shell-1')).toEqual({ state: UNCHANGED, cleared: true });
    });

    it('should update the state for an existing shell', () => {
        db.registerShell('shell-1', ADDED);
        db.registerShell('shell-1', UPDATED);

        expect(db.hasShell('shell-1')).toBe(true);
        expect(db.isShellIndexCleared('shell-1')).toBe(false);
        expect(db.getShell('shell-1')).toEqual({ state: UPDATED, cleared: false });
    });

    it('should replace an existing shell state with an unchanged state', () => {
        db.registerShell('shell-1', ADDED);
        db.registerShell('shell-1', UNCHANGED);

        expect(db.getShell('shell-1')).toEqual({ state: UNCHANGED, cleared: false });
    });

    it('should register submodels for shells and return the matching shell ids', () => {
        db.registerSubmodels({ 'submodel-1': null, 'submodel-2': '1' }, 'shell-1');

        db.registerSubmodels({ 'submodel-1': '2' }, 'shell-2');

        expect(db.getSubmodel('submodel-1')).toEqual({
            shellIds: ['shell-1', 'shell-2'],
            version: null,
        });

        expect(db.getSubmodel('submodel-2')).toEqual({
            shellIds: ['shell-1'],
            version: '1',
        });

        expect(db.getSubmodel('unknown-submodel')).toBeUndefined();
    });

    it('should register concept descriptions and detect them by id', () => {
        db.registerConceptDescription(createConceptDescription('concept-description-1'));
        db.registerConceptDescription(createConceptDescription('concept-description-2'));
        expect(db.hasConceptDescription('concept-description-1')).toBe(true);
        expect(db.hasConceptDescription('unknown-concept-description')).toBe(false);
    });

    it('should not register the same shell for a submodel twice', () => {
        db.registerSubmodels({ 'submodel-1': null }, 'shell-1');
        db.registerSubmodels({ 'submodel-1': null }, 'shell-1');

        expect(db.getSubmodel('submodel-1')).toEqual({
            shellIds: ['shell-1'],
            version: null,
        });
    });

    it('should clear all tracked shells and submodel registrations', () => {
        db.registerShell('shell-1', ADDED);
        db.registerSubmodels({ 'submodel-1': null }, 'shell-1');
        db.registerConceptDescription(createConceptDescription('concept-description-1'));

        db.clear();

        expect(db.hasShell('shell-1')).toBe(false);
        expect(db.isShellIndexCleared('shell-1')).toBe(false);
        expect(db.getSubmodel('submodel-1')).toBeUndefined();
        expect(db.hasConceptDescription('concept-description-1')).toBe(false);
    });
});

function createConceptDescription(id: string): aas.ConceptDescription {
    return {
        id,
        idShort: 'idShort',
        category: 'CONSTANT',
        description: [],
        isCaseOf: [],
        modelType: 'ConceptDescription',
    } satisfies aas.ConceptDescription;
}
