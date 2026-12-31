/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { container, instanceCachingFactory } from 'tsyringe';
import net from 'node:net';
import readline from 'node:readline';
import { existsSync, unlinkSync } from 'node:fs';
import { LOGGER, LogClient } from 'aas-package';

import { decode, Request, Response, encode } from './scan-protocols.js';
import { AAS_INDEX } from '../index/aas-index.js';
import { Variable } from '../variable.js';
import { MdbIndex } from '../index/mdb-index.js';
import { SqliteIndex } from '../index/sqlite-index.js';
import { Scanner } from './scanner.js';

const endpoint = process.env.SCAN_ENDPOINT;
if (!endpoint) {
    throw new Error('SCAN_ENDPOINT should be set');
}

container.register(LOGGER, { useFactory: instanceCachingFactory(() => new LogClient('aas-node-log')) });
container.register(AAS_INDEX, {
    useFactory: instanceCachingFactory(c => {
        const url = c.resolve(Variable).AAS_INDEX.toLocaleLowerCase();
        if (url.startsWith('mysql:')) {
            return c.resolve(MdbIndex);
        }

        return c.resolve(SqliteIndex);
    }),
});

const isPipe = process.platform === 'win32';
if (!isPipe && existsSync(endpoint)) {
    unlinkSync(endpoint);
}

const server = net.createServer(socket => {
    socket.setEncoding('utf8');
    const scanner = container.resolve(Scanner);
    scanner.on('event', data => {
        socket.write(encode(data) + '\n');
    });

    const rl = readline.createInterface({ input: socket, crlfDelay: Infinity });
    rl.on('line', line => {
        if (!line.trim()) {
            return;
        }

        let req: Request;
        try {
            req = decode<Request>(line);
        } catch {
            socket.write(encode({ id: -1, type: 'error', error: { message: 'invalid JSON' } }) + '\n');
            return;
        }

        scanner
            .handle(req)
            .then(result => {
                socket.write(encode({ id: req.id, type: 'result', result }) + '\n');
            })
            .catch(err => {
                const e = err as Error & { code?: string };
                const res: Response = { id: req.id, type: 'error', error: { message: e.message, code: e.code } };
                socket.write(encode(res) + '\n');
            });
    });

    socket.on('close', () => {
        container.resolve(LOGGER).info('Socket closed');
    });

    socket.on('error', err => {
        container.resolve(LOGGER).error('Socket error: ' + err?.message);
    });
});

server.listen(endpoint, () => process.send?.({ type: 'ready', endpoint }));
