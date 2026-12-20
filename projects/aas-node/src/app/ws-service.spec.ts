/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { container } from 'tsyringe';
import { describe, it, expect, beforeEach, Mocked } from 'vitest';
import { WsService } from './ws-service.js';
import { AAS_INDEX, AASIndex } from './index/aas-index.js';
import { createSpyObj } from '../test/mocks.js';
import { EndpointClientFactory } from './client/endpoint-client-factory.js';

describe('WsService', () => {
    let service: WsService;
    let index: Mocked<AASIndex>;
    let factory: Mocked<EndpointClientFactory>;

    beforeEach(() => {
        index = createSpyObj<AASIndex>([]);
        factory = createSpyObj<EndpointClientFactory>([]);
        container.clearInstances();
        container.register(AAS_INDEX, { useValue: index });
        container.register(EndpointClientFactory, { useValue: factory });
        container.registerSingleton(WsService);

        service = container.resolve(WsService);
    });

    it('should be created', () => {
        expect(service).toBeInstanceOf(WsService);
    });
});
