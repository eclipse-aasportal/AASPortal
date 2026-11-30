/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton } from 'tsyringe';
import { Body, Controller, Get, OperationId, Patch, Route, Security, Tags } from 'tsoa';
import { AppInfo, UserRole } from 'aas-core';
import { ApplicationInfo } from '../application-info.js';
import { USER_RIGHTS_STORE } from '../auth/user-rights-store.js';

@singleton()
@Route('/api/v1/app')
@Tags('App')
export class AppController extends Controller {
    private readonly applicationInfo = container.resolve(ApplicationInfo);
    private readonly userRights = container.resolve(USER_RIGHTS_STORE);

    /**
     * @summary Gets the application info.
     * @returns The application info.
     */
    @Get('info')
    @OperationId('getInfo')
    public async getInfo(): Promise<AppInfo> {
        return await this.applicationInfo.get();
    }

    /**
     * Changes the role of a user.
     * @param data.userId The ID of the user whose role is to be changed.
     * @param data.role The new role (`user` or `admin`) of the user.
     */
    @Patch('user-rights')
    @Security('oauth2', ['admin'])
    @OperationId('updateUserRights')
    public async updateUserRights(@Body() data: { userId: string; role: UserRole }): Promise<void> {
        await this.userRights.update(data.userId, { role: data.role });
    }
}
