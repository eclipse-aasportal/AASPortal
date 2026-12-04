/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import net from 'node:net';
import readline from 'node:readline';
import { existsSync, unlinkSync } from 'node:fs';
import { noop } from 'aas-core';

import { decode, Request, Response, encode } from './scan-protocols.js';

const endpoint = process.env.SCAN_ENDPOINT;
if (!endpoint) {
    throw new Error('SCAN_ENDPOINT should be set');
}

const isPipe = process.platform === 'win32';
if (!isPipe && existsSync(endpoint)) {
    unlinkSync(endpoint);
}

function handle(req: Request): unknown {
    switch (req.type) {
        case 'ping':
            return 'pong';
    }

    return null;
}

const server = net.createServer(socket => {
    socket.setEncoding('utf8');
    const rl = readline.createInterface({ input: socket, crlfDelay: Infinity });
    rl.on('line', line => {
        if (!line.trim()) {
            return;
        }

        let req: Request;
        try {
            req = decode<Request>(line);
        } catch {
            socket.write(encode({ id: -1, ok: false, error: { message: 'invalid JSON' } }) + '\n');
            return;
        }

        try {
            const result = handle(req);
            socket.write(encode({ id: req.id, ok: true, result }) + '\n');
        } catch (err) {
            const e = err as Error & { code?: string };
            const res: Response = { id: req.id, ok: false, error: { message: e.message, code: e.code } };
            socket.write(encode(res) + '\n');
        }
    });

    socket.on('close', () => {
        noop();
    });

    socket.on('error', () => {
        noop();
    });
});

server.listen(endpoint, () => process.send?.({ type: 'ready', endpoint }));
