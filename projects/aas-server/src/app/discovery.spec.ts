/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { beforeEach, describe, expect, it, Mocked } from 'vitest';

import { createDatabase, createSpyObj } from '../test/mocks.js';
import { Discovery } from './discovery.js';
import { Variable } from './variable.js';
import { container } from 'tsyringe';
import { Database } from './db/database.js';

describe('Discovery', () => {
    let variable: Mocked<Variable>;
    let database: Database;
    let discovery: Discovery;

    beforeEach(async () => {
        const tmpDir = await createDatabase();
        variable = createSpyObj<Variable>(
            {},
            {
                DATA: tmpDir,
                PAGE_SIZE: 100,
                CACHE_SIZE: 100,
            },
        );

        container.clearInstances();
        container.register(Variable, { useValue: variable });
        container.registerSingleton(Database);
        database = container.resolve(Database);
        await database.ready();
        discovery = new Discovery(database);
    });

    describe('getAASIdsByAssetLink', () => {
        it('gets all linked AAS IDs', async () => {
            const result = await discovery.getAASIdsByAssetLink(
                ['http://customer.com/assets/KHBVZJSQKIY'],
                100,
                undefined,
            );

            expect(result.result).toEqual(['http://customer.com/aas/9175_7013_7091_9168']);
        });
    });
});
