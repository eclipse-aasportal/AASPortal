/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { changeType, LiveData } from 'aas-core';
import { WebSocket } from 'ws';
import { HttpSocketItem } from './http-socket-item.js';
import { ApiClient } from '../../client/api/api-client.js';
import { SocketSubscription } from '../socket-subscription.js';

const delay = 300;

export class HttpSubscription extends SocketSubscription {
    private readonly items: HttpSocketItem[] = [];
    private active = false;
    private timeout?: NodeJS.Timeout;

    public constructor(
        private readonly client: ApiClient,
        private readonly socket: WebSocket,
        private readonly data: LiveData,
    ) {
        super();
    }

    public async open(): Promise<void> {
        if (this.timeout) {
            return;
        }

        await this.client.open();
        const env = await this.client.getEnvironment(this.data.address);
        const aas = env.assetAdministrationShells?.at(0);
        if (aas) {
            for (const node of this.data.nodes) {
                this.items.push(new HttpSocketItem(node, this.client.resolveNodeId(aas, node.nodeId)));
            }
        }

        this.timeout = setInterval(this.readValues, delay);
    }

    public close(): void {
        this.client.close();
        if (this.timeout) {
            clearInterval(this.timeout);
            this.timeout = undefined;
        }
    }

    private readonly readValues = async (): Promise<void> => {
        if (this.active) {
            return;
        }

        this.active = true;
        const results = await Promise.allSettled(
            this.items.map(item => this.client.readValue(item.url, item.node.valueType)),
        );

        const nodes = results
            .filter(result => result.status === 'fulfilled')
            .map((result, index) => {
                const node = this.items[index].node;
                node.value = changeType(result.value, node.valueType);
                node.timeStamp = Date.now();
                return node;
            });

        if (nodes.length > 0) {
            this.socket.send(
                JSON.stringify({
                    type: 'LiveNode[]',
                    data: nodes,
                }),
            );
        }

        this.active = false;
    };
}
