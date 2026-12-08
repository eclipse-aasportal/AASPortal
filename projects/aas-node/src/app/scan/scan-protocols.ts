/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { IndexChangeMessage } from 'aas-core';

export type RequestPayload =
    | { type: 'ping' }
    | { type: 'scan'; endpoint: string }
    | { type: 'cancel'; endpoint: string }
    | { type: 'getStatus'; endpoint: string };

export type Request = RequestPayload & { id: number };

export type Response =
    | { id: number; type: 'result'; result: unknown }
    | { id: number; type: 'error'; error: { message: string; code?: string } }
    | { type: 'event'; event: IndexChangeMessage };

export interface ScannerEventMap {
    event: [Response];
}

const replacer = (_k: string, v: unknown): unknown => (typeof v === 'bigint' ? { $bigint: v.toString() } : v);

const reviver = (_k: string, v: unknown): unknown =>
    v && typeof v === 'object' && '$bigint' in (v as object) ? BigInt((v as { $bigint: string }).$bigint) : v;

export const encode = (v: Request | Response): string => JSON.stringify(v, replacer);

export const decode = <T>(line: string): T => JSON.parse(line, reviver) as T;
