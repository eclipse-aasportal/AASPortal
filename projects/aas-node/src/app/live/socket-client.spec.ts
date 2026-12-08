/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { describe, beforeEach, it, expect, Mocked, vi } from 'vitest';
import { WebSocket } from 'ws';
import { SocketClient } from './socket-client.js';
import { createSpyObj } from '../../test/mocks.js';
import { SocketSubscription } from './socket-subscription.js';
describe('SocketClient', function () {
    let client: SocketClient;
    let ws: Mocked<WebSocket>;

    beforeEach(function () {
        ws = createSpyObj<WebSocket>(['on', 'off', 'send', 'close']);
        client = new SocketClient(ws);
    });

    it('should be created', function () {
        expect(client).toBeTruthy();
    });

    it('can subscribe for notifications', function () {
        expect(client.has('test')).toBeFalsy();
        const subscription = createSpyObj<SocketSubscription>(['open', 'close']);
        client.subscribe('test', subscription);
        expect(client.has('test')).toBeTruthy();

        client.send({ type: 'test', data: 42 });
        expect(ws.send).toHaveBeenCalled();
    });

    it('closes and replaces subscriptions', function () {
        const first = createSpyObj<SocketSubscription>(['open', 'close']);
        const replacement = createSpyObj<SocketSubscription>(['open', 'close']);

        client.subscribe('test', first);
        client.subscribe('test', replacement);

        expect(first.close).toHaveBeenCalledOnce();
        expect(replacement.open).toHaveBeenCalledOnce();

        client.close();
        expect(replacement.close).toHaveBeenCalledOnce();
        expect(ws.close).toHaveBeenCalledOnce();
        expect(client.has('test')).toBeFalsy();
    });

    it('is idempotent when closed', function () {
        client.close();
        client.close();

        expect(ws.close).toHaveBeenCalledOnce();
        expect(() => client.subscribe('test', createSpyObj<SocketSubscription>(['open', 'close']))).toThrow();
        expect(() => client.send({ type: 'test', data: 42 })).toThrow();
    });

    it('accepts Buffer and ArrayBuffer messages', function () {
        const message = vi.fn();
        client.on('message', message);
        const onMessage = vi.mocked(ws.on).mock.calls.find(call => call[0] === 'message')?.[1] as
            ((data: WebSocket.RawData) => void) | undefined;
        const secondFrame = Buffer.from('{"type":"test","data":43}');
        const arrayBuffer = secondFrame.buffer.slice(
            secondFrame.byteOffset,
            secondFrame.byteOffset + secondFrame.byteLength,
        );

        onMessage?.call(ws, Buffer.from('{"type":"test","data":42}'));
        onMessage?.call(ws, arrayBuffer);

        expect(message).toHaveBeenCalledTimes(2);
    });

    it('emits malformed JSON as an error', function () {
        const error = vi.fn();
        client.on('error', error);
        const onMessage = vi.mocked(ws.on).mock.calls.find(call => call[0] === 'message')?.[1] as
            ((data: WebSocket.RawData) => void) | undefined;

        onMessage?.call(ws, Buffer.from('{invalid'));

        expect(error).toHaveBeenCalledOnce();
        expect(vi.mocked(error).mock.calls[0][0]).toBeInstanceOf(Error);
    });

    it('cleans up subscriptions and normalizes the close reason', function () {
        const subscription = createSpyObj<SocketSubscription>(['open', 'close']);
        const close = vi.fn();
        client.subscribe('test', subscription);
        client.on('close', close);
        const onClose = vi.mocked(ws.on).mock.calls.find(call => call[0] === 'close')?.[1] as
            ((code: number, reason: Buffer) => void) | undefined;

        onClose?.call(ws, 1000, Buffer.from('done'));

        expect(subscription.close).toHaveBeenCalledOnce();
        expect(client.has('test')).toBeFalsy();
        expect(close).toHaveBeenCalledWith(1000, 'done', client);
    });
});
