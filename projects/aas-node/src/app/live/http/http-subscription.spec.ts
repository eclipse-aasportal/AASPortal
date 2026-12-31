/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { describe, beforeEach, it, expect, Mocked, vi } from 'vitest';
import { WebSocket } from 'ws';
import { aas, LiveData } from 'aas-core';
import { HttpSubscription } from './http-subscription.js';
import { ApiClient } from '../../client/api/api-client.js';
import { createSpyObj } from '../../../test/mocks.js';

describe('HttpSubscription', function () {
    let client: Mocked<ApiClient>;
    let socket: Mocked<WebSocket>;
    let subscription: HttpSubscription;

    beforeEach(() => {
        socket = createSpyObj<WebSocket>(['send']);
        client = createSpyObj<ApiClient>(['open', 'close', 'readValue', 'resolveNodeId', 'getEnvironment']);

        const reference: aas.Reference = {
            type: 'ModelReference',
            keys: [
                {
                    type: 'Submodel',
                    value: 'http://i40.customer.com/type/1/1/F13E8576F6488342',
                },
                {
                    type: 'Property',
                    value: 'GLN',
                },
            ],
        };

        const data: LiveData = {
            endpoint: 'FileSystem',
            address: 'address',
            id: 'http://customer.com/aas/9175_7013_7091_9168',
            nodes: [
                {
                    nodeId: JSON.stringify(reference),
                    valueType: 'xs:integer',
                },
            ],
        };

        subscription = new HttpSubscription(client, socket, data);
    });

    it('should be created', () => {
        expect(subscription).toBeTruthy();
    });

    it('open/close subscription', async () => {
        vi.useFakeTimers();
        client.getEnvironment.mockResolvedValue({
            assetAdministrationShells: [
                {
                    assetInformation: {
                        assetKind: 'Instance',
                    },
                    id: 'aas/1',
                    idShort: 'aas1',
                    modelType: 'AssetAdministrationShell',
                },
            ],
        });

        client.readValue.mockResolvedValue('42');
        await subscription.open();
        subscription.close();
        vi.advanceTimersByTime(500);
        expect(client.readValue).toHaveBeenCalledTimes(0);
        vi.useRealTimers();
    });
});
