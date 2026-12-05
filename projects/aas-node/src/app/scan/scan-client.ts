/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import net from 'node:net';
import readline from 'node:readline';
import { InjectionToken, Disposable } from 'tsyringe';
import { createEndpoint } from 'aas-package';
import { encode, decode, type Request, type RequestPayload, type Response } from './scan-protocols.js';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

export const SCAN_CLIENT: InjectionToken<ScanClient> = Symbol('SCAN_CLIENT');

export class ScanClient implements Disposable {
    private socket: net.Socket;
    private rl: readline.Interface;
    private nextId = 1;
    private pending = new Map<number, Pending>();
    private queue: Promise<unknown> = Promise.resolve();

    private constructor(socket: net.Socket) {
        this.socket = socket;
        this.socket.setEncoding('utf8');
        this.rl = readline.createInterface({ input: socket, crlfDelay: Infinity });
        this.rl.on('line', line => {
            const res = decode<Response>(line);
            if (res.type === 'event') {
                return;
            }

            const p = this.pending.get(res.id);
            if (!p) {
                return;
            }

            this.pending.delete(res.id);
            if (res.type === 'result') {
                p.resolve(res.result);
            } else {
                p.reject(Object.assign(new Error(res.error.message), { code: res.error.code }));
            }
        });

        const fail = (e: Error): void => {
            for (const p of this.pending.values()) {
                p.reject(e);
            }

            this.pending.clear();
        };

        socket.on('close', () => fail(new Error('Connection closed')));
        socket.on('error', fail);
    }

    public static connect(retries = 50): Promise<ScanClient> {
        return new Promise((resolve, reject) => {
            const attempt = (n: number): void => {
                const socket = net.connect(createEndpoint('aas-scan'));
                socket.once('connect', () => {
                    socket.removeAllListeners('error');
                    resolve(new ScanClient(socket));
                });

                socket.once('error', e => {
                    socket.destroy();
                    if (n <= 0) {
                        reject(e);
                    } else {
                        setTimeout(() => attempt(n - 1), 100);
                    }
                });
            };

            attempt(retries);
        });
    }

    public ping(): Promise<string> {
        return this.send<string>({ type: 'ping' });
    }

    public scan(endpoint: string): Promise<void> {
        return this.send<void>({ type: 'scan', endpoint });
    }

    public dispose(): void {
        this.socket.end();
    }

    private send<T>(req: RequestPayload): Promise<T> {
        const run = (): Promise<T> =>
            new Promise<T>((resolve, reject) => {
                const id = this.nextId++;
                this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
                this.socket.write(encode({ ...req, id } as Request) + '\n');
            });

        const p = this.queue.then(run, run);
        this.queue = p.catch(() => {});
        return p;
    }
}
