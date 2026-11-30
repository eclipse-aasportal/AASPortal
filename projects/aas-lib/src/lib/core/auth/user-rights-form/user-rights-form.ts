/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { email, form, FormField, required } from '@angular/forms/signals';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { TranslateDirective, TranslatePipe } from '@ngx-translate/core';
import { UserRole } from 'aas-core';
import { FormError } from '../../../shared/components/form-error/form-error';

export interface UserRightsData {
    userId: string;
    role: UserRole;
}

@Component({
    imports: [FormField, FormError, TranslateDirective, TranslatePipe],
    selector: 'fhg-user-rights',
    styleUrl: './user-rights-form.scss',
    templateUrl: './user-rights-form.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserRightsForm {
    private readonly modal = inject(NgbActiveModal);
    private readonly model = signal<UserRightsData>({ userId: '', role: UserRole.user });

    public readonly roles = [UserRole.user, UserRole.admin];
    public readonly form = form(this.model, schema => {
        required(schema.userId, { message: 'UserRightsForm.EMAIL_REQUIRED' });
        email(schema.userId, { message: 'UserRightsForm.INVALID_EMAIL' });
        required(schema.role);
    });

    public submit(event: Event): void {
        event.preventDefault();
        if (this.form().invalid()) {
            return;
        }

        this.modal.close(this.model());
    }

    public cancel(): void {
        this.modal.dismiss();
    }
}
