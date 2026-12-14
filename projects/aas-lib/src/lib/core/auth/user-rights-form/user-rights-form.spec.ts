/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { provideTranslateService } from '@ngx-translate/core';
import { UserRole } from 'aas-core';
import { beforeEach, describe, expect, it, Mocked } from 'vitest';
import { createSpyObj } from '../../../../test/mocks';
import { UserRightsForm } from './user-rights-form';

describe('UserRightsForm', () => {
    let fixture: ComponentFixture<UserRightsForm>;
    let modal: Mocked<NgbActiveModal>;

    beforeEach(async () => {
        modal = createSpyObj<NgbActiveModal>(['close', 'dismiss']);
        await TestBed.configureTestingModule({
            imports: [UserRightsForm],
            providers: [
                provideZonelessChangeDetection(),
                provideTranslateService(),
                { provide: NgbActiveModal, useValue: modal },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(UserRightsForm);
        fixture.detectChanges();
    });

    it('requires a valid email and closes with the selected role', () => {
        const element: HTMLElement = fixture.nativeElement;
        const email = element.querySelector<HTMLInputElement>('#AID_USER_RIGHTS_EMAIL')!;
        const role = element.querySelector<HTMLSelectElement>('#AID_USER_RIGHTS_ROLE')!;
        const submit = element.querySelector<HTMLButtonElement>('button[type=submit]')!;
        expect(submit.disabled).toBe(true);

        email.value = 'invalid';
        email.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(submit.disabled).toBe(true);
        fixture.componentInstance.submit(new Event('submit'));
        expect(modal.close).not.toHaveBeenCalled();

        email.value = 'other@example.com';
        email.dispatchEvent(new Event('input'));
        role.value = UserRole.admin;
        role.dispatchEvent(new Event('input'));
        role.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(submit.disabled).toBe(false);
        element.querySelector('form')!.dispatchEvent(new Event('submit'));
        expect(modal.close).toHaveBeenCalledWith({ userId: 'other@example.com', role: UserRole.admin });
    });

    it('dismisses without submitting on cancel', () => {
        fixture.componentInstance.cancel();
        expect(modal.dismiss).toHaveBeenCalledOnce();
        expect(modal.close).not.toHaveBeenCalled();
    });
});
