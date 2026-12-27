import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import {
  ApiException, CancelWorkOrderRequest, TransitionWorkOrderRequest, UpdateWorkOrderRequest,
  WorkOrderAuditEventItem, WorkOrderAuditEventType, WorkOrderDetail, WorkOrderPriority, WorkOrderStatus
} from '../../api/generated/work-orders-api';
import { WorkOrderFacade } from '../../core/work-order.facade';
import { AuthService } from '../../core/auth.service';
import { readApiProblem } from '../../core/api-error';
import { dateTimeLocalValidator, formatDateTimeLocal, parseDateTimeLocal } from '../../core/date-time';

@Component({
  selector: 'app-work-order-detail',
  standalone: true,
  imports: [DatePipe, ReactiveFormsModule, RouterLink],
  templateUrl: './work-order-detail.component.html',
  styleUrl: './work-orders.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkOrderDetailComponent implements OnInit {
  private readonly facade = inject(WorkOrderFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);

  readonly canDispatch = this.auth.roles.some(role => role === 'Operations.Dispatcher' || role === 'Operations.Manager');
  readonly canManage = this.auth.roles.includes('Operations.Manager');
  readonly item = signal<WorkOrderDetail | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly notFound = signal(false);
  readonly conflict = signal(false);
  readonly editing = signal(false);
  readonly priorities = Object.values(WorkOrderPriority);

  readonly auditEvents = signal<WorkOrderAuditEventItem[]>([]);
  readonly auditLoading = signal(false);
  readonly auditError = signal<string | null>(null);

  readonly isOpen = computed(() => {
    const status = this.item()?.status;
    return status !== undefined && status !== WorkOrderStatus.Completed && status !== WorkOrderStatus.Cancelled;
  });
  readonly requiresAssigneeOnEdit = computed(() => {
    const status = this.item()?.status;
    return status !== undefined && status !== WorkOrderStatus.Planned;
  });
  readonly transitionTargets = computed(() => this.targetsFor(this.item()?.status));
  readonly requiresTransitionAssignee = computed(() => this.selectedTargetStatus() === WorkOrderStatus.Dispatched);
  private readonly selectedTargetStatus = signal<WorkOrderStatus>(WorkOrderStatus.Dispatched);

  readonly form = new FormGroup({
    site: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
    summary: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(300)] }),
    priority: new FormControl(WorkOrderPriority.Standard, { nonNullable: true }),
    dueAt: new FormControl('', { nonNullable: true, validators: [Validators.required, dateTimeLocalValidator] }),
    assignee: new FormControl('', { nonNullable: true, validators: Validators.maxLength(120) })
  });
  readonly transition = new FormGroup({
    targetStatus: new FormControl(WorkOrderStatus.Dispatched, { nonNullable: true }),
    assignee: new FormControl('', { nonNullable: true, validators: Validators.maxLength(120) })
  });
  readonly cancellation = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(500)] });
  readonly cancellationForm = new FormGroup({ reason: this.cancellation });

  ngOnInit(): void {
    this.transition.controls.targetStatus.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(target => this.syncTransitionAssigneeValidators(target));
    this.load();
  }

  load(): void {
    const id = this.route.snapshot.paramMap.get('id')!;
    this.loading.set(true);
    this.error.set(null);
    this.notFound.set(false);
    this.conflict.set(false);
    this.item.set(null);
    this.auditEvents.set([]);
    this.auditError.set(null);

    this.facade.get(id)
      .pipe(finalize(() => this.loading.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: item => {
          this.item.set(item);
          this.patch(item);
          this.loadAuditEvents(item.id ?? id);
        },
        error: error => {
          if (ApiException.isApiException(error) && error.status === 404) this.notFound.set(true);
          else this.error.set('Work order could not be loaded.');
        }
      });
  }

  loadAuditEvents(id = this.item()?.id ?? this.route.snapshot.paramMap.get('id')!): void {
    if (!id) return;
    this.auditLoading.set(true);
    this.auditError.set(null);
    this.facade.auditEvents(id)
      .pipe(finalize(() => this.auditLoading.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: events => this.auditEvents.set(events ?? []),
        error: () => {
          this.auditEvents.set([]);
          this.auditError.set('Audit history could not be loaded.');
        }
      });
  }

  save(): void {
    const item = this.item();
    if (!this.canDispatch || !item?.id || !item.version || !this.isOpen() || this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    // A local minute cannot distinguish both occurrences of a repeated DST hour.
    const dueAt = item.dueAt && value.dueAt === formatDateTimeLocal(item.dueAt)
      ? item.dueAt
      : parseDateTimeLocal(value.dueAt);
    if (!dueAt) {
      this.form.controls.dueAt.setErrors({ dateTimeLocal: true });
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    this.conflict.set(false);
    const trimmedAssignee = value.assignee.trim();
    this.facade.update(item.id, new UpdateWorkOrderRequest({
      site: value.site,
      summary: value.summary,
      priority: value.priority,
      assignee: trimmedAssignee || undefined,
      dueAt,
      version: item.version
    }))
      .pipe(finalize(() => this.saving.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: updated => {
          this.item.set(updated);
          this.editing.set(false);
          this.patch(updated);
        },
        error: error => this.applyProblem(error, this.form)
      });
  }

  advance(): void {
    const item = this.item();
    if (!this.canDispatch || !item?.id || !item.version || this.transition.invalid || this.saving()) {
      this.transition.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    this.conflict.set(false);
    const value = this.transition.getRawValue();
    const assignee = value.targetStatus === WorkOrderStatus.Dispatched ? value.assignee.trim() || undefined : undefined;
    this.facade.transition(item.id, new TransitionWorkOrderRequest({
      targetStatus: value.targetStatus,
      assignee,
      version: item.version
    }))
      .pipe(finalize(() => this.saving.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: updated => {
          this.item.set(updated);
          this.patch(updated);
          this.loadAuditEvents(updated.id ?? item.id!);
        },
        error: error => this.applyProblem(error, this.transition)
      });
  }

  cancel(): void {
    const item = this.item();
    if (!this.canManage || !item?.id || !item.version || !this.isOpen() || this.cancellationForm.invalid || this.saving()) {
      this.cancellationForm.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    this.conflict.set(false);
    this.facade.cancel(item.id, new CancelWorkOrderRequest({ reason: this.cancellation.value.trim(), version: item.version }))
      .pipe(finalize(() => this.saving.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: updated => {
          this.item.set(updated);
          this.editing.set(false);
          this.cancellation.reset();
          this.patch(updated);
          this.loadAuditEvents(updated.id ?? item.id!);
        },
        error: error => this.applyProblem(error, this.cancellationForm)
      });
  }

  auditEventLabel(type?: WorkOrderAuditEventType): string {
    switch (type) {
      case WorkOrderAuditEventType.StatusChanged: return 'Status changed';
      case WorkOrderAuditEventType.Cancelled: return 'Cancelled';
      default: return 'Audit event';
    }
  }

  private patch(item: WorkOrderDetail): void {
    const assigneeValidators = item.status === WorkOrderStatus.Planned
      ? [Validators.maxLength(120)]
      : [Validators.required, Validators.maxLength(120)];
    this.form.controls.assignee.setValidators(assigneeValidators);
    this.form.controls.assignee.updateValueAndValidity({ emitEvent: false });

    this.form.setValue({
      site: item.site ?? '',
      summary: item.summary ?? '',
      priority: item.priority ?? WorkOrderPriority.Standard,
      dueAt: formatDateTimeLocal(item.dueAt),
      assignee: item.assignee ?? ''
    });

    const firstTarget = this.targetsFor(item.status)[0];
    if (firstTarget) {
      this.transition.controls.targetStatus.setValue(firstTarget, { emitEvent: false });
      this.transition.controls.assignee.setValue(
        firstTarget === WorkOrderStatus.Dispatched ? item.assignee ?? '' : '',
        { emitEvent: false }
      );
      this.syncTransitionAssigneeValidators(firstTarget);
    }
  }

  private syncTransitionAssigneeValidators(target: WorkOrderStatus): void {
    this.selectedTargetStatus.set(target);
    const validators = target === WorkOrderStatus.Dispatched
      ? [Validators.required, Validators.maxLength(120)]
      : [Validators.maxLength(120)];
    this.transition.controls.assignee.setValidators(validators);
    this.transition.controls.assignee.updateValueAndValidity({ emitEvent: false });
  }

  private applyProblem(error: unknown, form?: FormGroup): void {
    if (ApiException.isApiException(error) && error.status === 409) {
      this.conflict.set(true);
      this.error.set(null);
      return;
    }
    const problem = readApiProblem(error);
    this.error.set(problem.detail ?? problem.title ?? 'The operation failed.');
    for (const [name, messages] of Object.entries(problem.errors ?? {})) {
      form?.get(name[0].toLowerCase() + name.slice(1))?.setErrors({ server: messages.join(' ') });
    }
  }

  private targetsFor(status?: WorkOrderStatus): WorkOrderStatus[] {
    switch (status) {
      case WorkOrderStatus.Planned: return [WorkOrderStatus.Dispatched];
      case WorkOrderStatus.Dispatched: return [WorkOrderStatus.InProgress];
      case WorkOrderStatus.InProgress: return [WorkOrderStatus.Blocked, WorkOrderStatus.Completed];
      case WorkOrderStatus.Blocked: return [WorkOrderStatus.InProgress, WorkOrderStatus.Completed];
      default: return [];
    }
  }
}
