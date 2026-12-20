/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { beforeEach, describe, expect, it, Mocked } from 'vitest';
import { container } from 'tsyringe';
import { fileURLToPath } from 'url';
import { LOGGER, Logger } from 'aas-package';

import { PackageRepository } from './package-repository.js';
import { Variable } from './variable.js';
import { createDatabase, createSpyObj } from '../test/mocks.js';
import { AasxPackageBuilder } from './aasx-package-builder.js';
import { Database } from './db/database.js';

const PACKAGE_ID = 'WYv7aQvE5fqNf6ERYmf8T';

describe('PackageRepository', () => {
    let logger: Mocked<Logger>;
    let variable: Mocked<Variable>;
    let repository: PackageRepository;
    let database: Database;

    beforeEach(async () => {
        const dbDir = await createDatabase();
        logger = createSpyObj<Logger>(['info', 'warning', 'error']);
        variable = createSpyObj<Variable>(
            {},
            {
                DATA: dbDir,
                PAGE_SIZE: 100,
                CACHE_SIZE: 100,
                ASSETS: fileURLToPath(new URL('../test/assets', import.meta.url)),
            },
        );

        container.clearInstances();
        container.register(LOGGER, { useValue: logger });
        container.register(Variable, { useValue: variable });
        container.registerSingleton(Database);
        container.registerSingleton(AasxPackageBuilder);
        container.registerSingleton(PackageRepository);

        database = container.resolve(Database);
        await database.ready();
        repository = container.resolve(PackageRepository);
    });

    describe('add', () => {
        it('adds an aasx file', async () => {
            const path = fileURLToPath(new URL('../test/assets/mvp-dpp-1.0.0.aasx', import.meta.url));
            const packageId = await repository.add(path, 'mvp-dpp-1.0.0.aasx');
            expect(packageId).toBeTruthy();
        });
    });

    describe('delete', () => {
        it('deletes an aasx package', async () => {
            await expect(repository.delete(PACKAGE_ID)).resolves.toBe(void 0);
        });
    });

    describe('update', () => {
        it('updates an aasx file', async () => {
            const path = fileURLToPath(new URL('../test/assets/example-motor.aasx', import.meta.url));
            await expect(repository.update(PACKAGE_ID, path)).resolves.toBe(void 0);
        });

        it('throws an error', async () => {
            const path = './src/test/assets/example-motor.aasx';
            await expect(repository.update('unknown', path)).rejects.toThrow();
        });
    });

    describe('getPackages', () => {
        it('gets all packages', async () => {
            const result = await repository.getPackages();
            expect(result.result.length).toBe(1);
        });
    });

    describe('getPackage', () => {
        it('downloads a package', async () => {
            const result = await repository.getPackage(PACKAGE_ID);
            expect(result.filename).toEqual('Example_AAS_ServoDCMotor_21.aasx');
        });

        it('throws an error', async () => {
            await expect(repository.getPackage('unknown')).rejects.toThrow();
        });
    });
});
