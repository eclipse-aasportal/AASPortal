/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

export type RequestPayload = { type: 'ping' };

export type Request = RequestPayload & { id: number };

export type Response =
    { id: number; ok: true; result: unknown } | { id: number; ok: false; error: { message: string; code?: string } };

const replacer = (_k: string, v: unknown): unknown => (typeof v === 'bigint' ? { $bigint: v.toString() } : v);

const reviver = (_k: string, v: unknown): unknown =>
    v && typeof v === 'object' && '$bigint' in (v as object) ? BigInt((v as { $bigint: string }).$bigint) : v;

export const encode = (v: Request | Response): string => JSON.stringify(v, replacer);

export const decode = <T>(line: string): T => JSON.parse(line, reviver) as T;
