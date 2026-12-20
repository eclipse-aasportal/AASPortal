/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { beforeEach, describe, expect, it } from 'vitest';

import { Variable } from './variable.js';
import { ConceptDescriptionRepository } from './concept-description-repository.js';
import { createDatabase, createSpyObj } from '../test/mocks.js';
import { container } from 'tsyringe';
import { Database } from './db/database.js';

describe('ConceptDescriptionRepository', () => {
    let variable: Variable;
    let database: Database;
    let repository: ConceptDescriptionRepository;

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

        container.register(Variable, { useValue: variable });
        container.registerSingleton(Database);
        container.registerSingleton(ConceptDescriptionRepository);
        database = container.resolve(Database);
        await database.ready();
        repository = container.resolve(ConceptDescriptionRepository);
    });

    describe('getConceptDescriptions', () => {
        it('gets all concept descriptions', async () => {
            const result = await repository.getConceptDescriptions();
            expect(result.result.length).toBe(19);
        });
    });

    describe('getConceptDescription', () => {
        it('gets a concept description', async () => {
            const cd = await repository.getConceptDescription(
                'www.vdi2770.com/blatt1/Entwurf/Okt18/cd/DocumentClassification/ClassificationSystem',
            );

            expect(cd?.id).toEqual(
                'www.vdi2770.com/blatt1/Entwurf/Okt18/cd/DocumentClassification/ClassificationSystem',
            );
        });

        it('throws an Error (unknown concept description)', async () => {
            await expect(repository.getConceptDescription('unknown')).rejects.toThrow();
        });
    });

    describe('deleteConceptDescription', () => {
        it('gets a concept description', async () => {
            await expect(
                repository.deleteConceptDescription(
                    'www.vdi2770.com/blatt1/Entwurf/Okt18/cd/DocumentClassification/ClassificationSystem',
                ),
            ).resolves.toBe(void 0);
        });

        it('throws an Error (unknown concept description)', async () => {
            await expect(repository.deleteConceptDescription('unknown')).rejects.toThrow();
        });
    });
});
