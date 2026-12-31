/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { aas, AASDocument } from 'aas-core';
import { CarbonFootprintViewState } from './carbon-footprint-view.state';
import { CarbonFootprintState } from './carbon-footprint.state';

import carbon_footprint_1_0 from '../../../test/assets/carbon-footprint-1-0.json';

describe('CarbonFootprintViewState', () => {
    let service: CarbonFootprintViewState;
    let document: AASDocument;
    let submodel: aas.Submodel | undefined;

    beforeEach(() => {
        document = {
            address: '',
            idShort: 'CarbonFootprint',
            version: '1.0',
            id: 'https://admin-shell.io/idta/aas/CarbonFootprintAAS/1/0',
            endpoint: 'Test',
            content: carbon_footprint_1_0 as aas.Environment,
        };

        submodel = document.content?.submodels?.at(0);
        if (!submodel) {
            throw new Error('Submodel not found');
        }

        TestBed.configureTestingModule({
            providers: [CarbonFootprintViewState, provideTranslateService()],
        });

        service = TestBed.inject(CarbonFootprintViewState);
        service.update({ tuples: [[document, submodel]] });
    });

    it('should be created', () => {
        expect(service).toBeTruthy();
    });

    it('should provide a state for the CarbonFootprint component', () => {
        expect(service.carbonFootprintState).toBeInstanceOf(CarbonFootprintState);
    });

    it('should provide tuples', () => {
        expect(service.tuples()).toEqual([[document, submodel]]);
    });
});
