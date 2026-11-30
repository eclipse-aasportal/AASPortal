/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { beforeEach, describe, expect, it, Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { UserRole } from 'aas-core';
import { of, Subject, throwError } from 'rxjs';

import { NotifyService } from '../notify/notify.service';
import { AuthService } from './auth.service';
import { AuthComponent } from './auth.component';
import { createSpyObj } from '../../../test/mocks';

describe('AuthComponent', () => {
    let auth: Mocked<AuthService>;
    let notify: Mocked<NotifyService>;
    let closed: Subject<{ userId: string; role: UserRole }>;
    let modal: { open: ReturnType<typeof vi.fn> };
    const authenticated = signal(false);
    const role = signal<UserRole | undefined>(undefined);

    beforeEach(async () => {
        authenticated.set(false);
        role.set(undefined);
        closed = new Subject();
        modal = { open: vi.fn().mockReturnValue({ closed: closed.asObservable() }) };
        notify = createSpyObj<NotifyService>(['error', 'info']);
        auth = createSpyObj<AuthService>(['login', 'updateUserRights'], {
            name: signal<string | undefined>(undefined),
            isAuthenticated: authenticated,
            role,
        });

        await TestBed.configureTestingModule({
            providers: [
                provideZonelessChangeDetection(),
                { provide: NgbModal, useValue: modal },
                {
                    provide: AuthService,
                    useValue: auth,
                },
                {
                    provide: NotifyService,
                    useValue: notify,
                },
                provideTranslateService(),
            ],
            imports: [AuthComponent],
        }).compileComponents();
    });

    it('should create', () => {
        const fixture = TestBed.createComponent(AuthComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges();
        expect(component).toBeTruthy();
    });

    it('shows user rights only to authenticated administrators', () => {
        const fixture = TestBed.createComponent(AuthComponent);
        const menuItem = (): HTMLElement | null =>
            fixture.nativeElement.querySelector('[translate="Auth.USER_RIGHTS"]');
        fixture.detectChanges();
        expect(menuItem()).toBeNull();
        authenticated.set(true);
        role.set(UserRole.user);
        fixture.detectChanges();
        expect(menuItem()).toBeNull();
        role.set(UserRole.admin);
        fixture.detectChanges();
        expect(menuItem()).not.toBeNull();
        authenticated.set(false);
        fixture.detectChanges();
        expect(menuItem()).toBeNull();
    });

    it('updates rights on confirmation and not on dismissal', () => {
        const fixture = TestBed.createComponent(AuthComponent);
        auth.updateUserRights.mockReturnValue(of(void 0));
        fixture.componentInstance.openUserRights().subscribe();
        closed.complete();
        expect(auth.updateUserRights).not.toHaveBeenCalled();

        closed = new Subject();
        modal.open.mockReturnValue({ closed: closed.asObservable() });
        fixture.componentInstance.openUserRights().subscribe();
        closed.next({ userId: 'other@example.com', role: UserRole.admin });
        expect(auth.updateUserRights).toHaveBeenCalledWith('other@example.com', UserRole.admin);
        expect(notify.info).toHaveBeenCalledWith('UserRightsForm.UPDATED', { userId: 'other@example.com' });
    });

    it('reports an update failure', () => {
        const fixture = TestBed.createComponent(AuthComponent);
        const error = new Error('update failed');
        auth.updateUserRights.mockReturnValue(throwError(() => error));
        fixture.componentInstance.openUserRights().subscribe();
        closed.next({ userId: 'other@example.com', role: UserRole.user });
        expect(notify.error).toHaveBeenCalledWith(error);
        expect(notify.info).not.toHaveBeenCalled();
    });
});
