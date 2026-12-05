/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { fork, type ChildProcess } from 'child_process';
import { fileURLToPath } from 'url';
import { InjectionToken, Disposable } from 'tsyringe';
import { createEndpoint } from 'aas-package';

export interface ScanHost extends Disposable {
    endpoint: string;
    child: ChildProcess;
}

export const SCAN_HOST: InjectionToken<ScanHost> = Symbol('SCAN_HOST');

export async function startScanHost(): Promise<ScanHost> {
    const endpoint = createEndpoint('aas-scan');
    const child: ChildProcess = fork(fileURLToPath(new URL('./scan-server.js', import.meta.url)), {
        env: { ...process.env, SCAN_ENDPOINT: endpoint },
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });

    await new Promise<void>((resolve, reject) => {
        child.once('message', (message: { type: string }): void => {
            if (message.type === 'ready') {
                resolve();
            } else {
                reject(new Error('unexpected message'));
            }
        });

        child.once('exit', (code: number | null): void => reject(new Error(`scan-server : ${code}`)));
    });

    const dispose = (): Promise<void> =>
        new Promise<void>((resolve): void => {
            child.once('exit', (): void => resolve());
            child.kill('SIGTERM');
        });

    return { endpoint, child, dispose };
}
