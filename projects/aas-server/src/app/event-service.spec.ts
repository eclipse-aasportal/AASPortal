/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type express from 'express';
import type { Stats } from 'aas-core';
import { EventService } from './event-service.js';

type MockClient = {
    write: Mock<(chunk: string) => boolean>;
    flush: Mock<() => void>;
    end: Mock<() => express.Response>;
};

function createClient(): MockClient & { response: express.Response } {
    const client: Partial<express.Response> & MockClient = {
        write: vi.fn<(chunk: string) => boolean>(),
        flush: vi.fn<() => void>(),
        end: vi.fn<() => express.Response>(),
    };

    return { ...client, response: client as express.Response };
}

describe('EventService', () => {
    let service: EventService;
    const stats: Stats = { packages: 1, shells: 2, submodels: 3, conceptDescriptions: 4 };

    beforeEach(() => {
        vi.useFakeTimers();
        service = new EventService();
    });

    afterEach(() => {
        service.dispose();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('does not send events when no broadcast is pending', () => {
        const client = createClient();
        service.registerClient(client.response);

        vi.advanceTimersByTime(6000);

        expect(client.write).not.toHaveBeenCalled();
        expect(client.flush).not.toHaveBeenCalled();
    });

    it('sends and flushes a pending broadcast to every client at the next interval, only once', () => {
        const clients = [createClient(), createClient()];
        for (const client of clients) {
            service.registerClient(client.response);
        }

        service.broadcast(stats);
        vi.advanceTimersByTime(1999);
        for (const client of clients) {
            expect(client.write).not.toHaveBeenCalled();
            expect(client.flush).not.toHaveBeenCalled();
        }

        vi.advanceTimersByTime(1);
        for (const client of clients) {
            expect(client.write).toHaveBeenCalledExactlyOnceWith(
                'data: {"packages":1,"shells":2,"submodels":3,"conceptDescriptions":4}\n\n',
            );
            expect(client.flush).toHaveBeenCalledOnce();
            expect(client.write).toHaveBeenCalledBefore(client.flush);
        }

        vi.advanceTimersByTime(4000);
        for (const client of clients) {
            expect(client.write).toHaveBeenCalledOnce();
            expect(client.flush).toHaveBeenCalledOnce();
        }
    });

    it('broadcasts only the latest stats received before each interval', () => {
        const client = createClient();
        const updatedStats: Stats = { ...stats, packages: 5 };
        service.registerClient(client.response);

        service.broadcast(stats);
        service.broadcast(updatedStats);
        vi.advanceTimersByTime(2000);

        expect(client.write).toHaveBeenCalledExactlyOnceWith(`data: ${JSON.stringify(updatedStats)}\n\n`);

        service.broadcast(stats);
        vi.advanceTimersByTime(2000);

        expect(client.write).toHaveBeenCalledTimes(2);
        expect(client.write).toHaveBeenLastCalledWith(`data: ${JSON.stringify(stats)}\n\n`);
        expect(client.flush).toHaveBeenCalledTimes(2);
    });

    it('does not duplicate deliveries when a client is registered twice', () => {
        const client = createClient();
        service.registerClient(client.response);
        service.registerClient(client.response);

        service.broadcast(stats);
        vi.advanceTimersByTime(2000);

        expect(client.write).toHaveBeenCalledOnce();
        expect(client.flush).toHaveBeenCalledOnce();
    });

    it('stops broadcasting to an unregistered client without closing it', () => {
        const removed = createClient();
        const remaining = createClient();
        service.registerClient(removed.response);
        service.registerClient(remaining.response);
        service.broadcast(stats);
        service.unregisterClient(removed.response);

        vi.advanceTimersByTime(2000);

        expect(removed.write).not.toHaveBeenCalled();
        expect(removed.flush).not.toHaveBeenCalled();
        expect(removed.end).toHaveBeenCalled();
        expect(remaining.write).toHaveBeenCalledExactlyOnceWith(`data: ${JSON.stringify(stats)}\n\n`);
        expect(remaining.flush).toHaveBeenCalledOnce();
    });

    it('emits immediately to an unregistered client without replacing a pending broadcast', () => {
        const direct = createClient();
        const subscriber = createClient();
        const directStats: Stats = { ...stats, shells: 6 };
        service.registerClient(subscriber.response);
        service.broadcast(stats);

        service.emit(direct.response, directStats);

        expect(direct.write).toHaveBeenCalledExactlyOnceWith(`data: ${JSON.stringify(directStats)}\n\n`);
        expect(direct.flush).toHaveBeenCalledOnce();
        expect(direct.write).toHaveBeenCalledBefore(direct.flush);
        expect(subscriber.write).not.toHaveBeenCalled();

        vi.advanceTimersByTime(2000);

        expect(subscriber.write).toHaveBeenCalledExactlyOnceWith(`data: ${JSON.stringify(stats)}\n\n`);
        expect(direct.write).toHaveBeenCalledOnce();
    });

    it('ends registered clients and cancels pending broadcasts when disposed', () => {
        const clients = [createClient(), createClient()];
        for (const client of clients) {
            service.registerClient(client.response);
        }

        service.broadcast(stats);
        service.dispose();
        vi.advanceTimersByTime(6000);
        service.dispose();

        expect(vi.getTimerCount()).toBe(0);
        for (const client of clients) {
            expect(client.end).toHaveBeenCalledOnce();
            expect(client.write).not.toHaveBeenCalled();
            expect(client.flush).not.toHaveBeenCalled();
        }
    });
});
