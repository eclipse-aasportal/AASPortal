/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { beforeEach, describe, expect, it, Mocked } from 'vitest';
import { WebSocket } from 'ws';
import { Logger } from 'aas-package';
import { OpcuaSubscription } from './opcua-subscription.js';
import { createSpyObj } from '../../../test/mocks.js';
import { OpcuaClient } from '../../client/opcua/opcua-client.js';

describe('OpcuaSubscription', function () {
    let subscription: OpcuaSubscription;
    let logger: Mocked<Logger>;
    let socket: Mocked<WebSocket>;
    let server: Mocked<OpcuaClient>;

    beforeEach(function () {
        logger = createSpyObj<Logger>(['error', 'warning', 'info']);
        socket = createSpyObj<WebSocket>([]);
        server = createSpyObj<OpcuaClient>(['getSession']);
        subscription = new OpcuaSubscription(logger, socket, server, [
            {
                nodeId: 'ns=1;i=42',
                valueType: 'xs:integer',
            },
        ]);
    });

    it('should be created', function () {
        expect(subscription).toBeTruthy();
    });
});
