/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import 'reflect-metadata';
import { afterEach, describe, beforeEach, it, expect, Mocked, vi } from 'vitest';
import { container } from 'tsyringe';
import express, { Express, json, urlencoded } from 'express';
import request from 'supertest';
import { LOGGER, Logger } from 'aas-package';
import { AppInfo, ApplicationError } from 'aas-core';

import { ApplicationInfo } from '../application-info.js';
import { createSpyObj } from '../../test/mocks.js';
import { Variable } from '../variable.js';
import { RegisterRoutes } from '../routes/routes.js';
import { Authentication } from './authentication.js';
import { errorHandler } from '../error-handler.js';
import { USER_RIGHTS_STORE, UserRightsStore } from '../auth/user-rights-store.js';

describe('AppController', () => {
    let app: Express;
    let logger: Logger;
    let applicationInfo: Mocked<ApplicationInfo>;
    let variable: Mocked<Variable>;
    let userRights: Mocked<UserRightsStore>;

    beforeEach(() => {
        container.clearInstances();
        logger = createSpyObj<Logger>(['error', 'warning', 'info']);
        variable = createSpyObj<Variable>({}, {});
        applicationInfo = createSpyObj<ApplicationInfo>(['get']);
        vi.spyOn(Authentication, 'authentication').mockResolvedValue({ id: 'john.doe@email.com', name: 'John Doe' });
        userRights = createSpyObj<UserRightsStore>(['update']);
        userRights.update.mockResolvedValue(void 0);

        container.registerInstance(LOGGER, logger);
        container.registerInstance(Variable, variable);
        container.registerInstance(ApplicationInfo, applicationInfo);
        container.registerInstance(USER_RIGHTS_STORE, userRights);

        app = express();
        app.use(json());
        app.use(urlencoded({ extended: true }));
        app.set('trust proxy', 1);

        RegisterRoutes(app);
        app.use(errorHandler);
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.resetAllMocks();
        vi.restoreAllMocks();
    });

    it('getInfo: /api/v1/app/info', async () => {
        const data: AppInfo = {
            name: 'aas-portal-project',
            version: '2.0.0',
            description: 'Web-based visualization and control of asset administration shells.',
            author: 'Fraunhofer IOSB-INA e.V.',
            homepage: 'https://www.iosb-ina.fraunhofer.de/',
            license: 'Apache-2.0',
            libraries: [
                {
                    name: 'Library',
                    version: '1.0',
                    description: 'A library.',
                    license: 'MIT',
                    licenseText: 'License text...',
                    homepage: 'https://www.iosb-ina.fraunhofer.de/',
                },
            ],
        };

        applicationInfo.get.mockResolvedValue(data);
        const response = await request(app).get('/api/v1/app/info');
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual(data);
    });

    it('updateUserRights: /api/v1/app/user-rights', async () => {
        const data = { userId: 'john.doe@email.com', role: 'admin' };
        const response = await request(app).patch('/api/v1/app/user-rights').send(data);
        expect(response.statusCode).toBe(204);
    });

    it('updateUserRights admin authentication failure', async () => {
        const data = { userId: 'john.doe@email.com', role: 'admin' };
        vi.mocked(Authentication.authentication).mockRejectedValueOnce(
            new ApplicationError('UNAUTHENTICATED_ACCESS', undefined, 401),
        );

        const response = await request(app).patch('/api/v1/app/user-rights').send(data);
        expect(response.statusCode).toBe(401);
    });

    it('reports a missing rights record', async () => {
        userRights.update.mockRejectedValueOnce(
            new ApplicationError('Error.USER_RIGHTS_NOT_FOUND', { id: 'missing@example.com' }, 404),
        );
        const response = await request(app)
            .patch('/api/v1/app/user-rights')
            .send({ userId: 'missing@example.com', role: 'admin' });
        expect(response.statusCode).toBe(404);
        expect(response.body.message).toBe('Error.USER_RIGHTS_NOT_FOUND');
    });
});
