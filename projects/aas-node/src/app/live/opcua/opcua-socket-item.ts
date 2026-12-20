/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { ClientMonitoredItem, DataValue } from 'node-opcua';
import { WebSocket } from 'ws';
import { Logger } from 'aas-package';
import { LiveNode } from 'aas-core';
import { SocketItem } from '../socket-item.js';

export class OpcuaSocketItem implements SocketItem {
    private item?: ClientMonitoredItem;

    public constructor(
        private readonly logger: Logger,
        private readonly socket: WebSocket,
        public readonly node: LiveNode,
    ) {}

    public subscribe(item: ClientMonitoredItem): void {
        this.item = item;
        this.item.on('changed', this.valueChanged);
        this.item.on('err', this.onError);
    }

    public unsubscribe(): void {
        if (this.item) {
            this.item.off('changed', this.valueChanged);
            this.item.off('err', this.onError);
            this.item.terminate();
        }
    }

    private valueChanged = (dataValue: DataValue): void => {
        this.node.value = dataValue.value.value;
        this.node.timeStamp = dataValue.serverTimestamp?.valueOf();
        this.socket.send(
            JSON.stringify({
                type: 'LiveNode[]',
                data: [this.node],
            }),
        );
    };

    private onError = (message: string): void => {
        this.logger.error(message);
    };
}
