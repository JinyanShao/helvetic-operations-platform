import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiException, WorkOrderAuditEventItem, WorkOrderAuditEventType, WorkOrderDetail, WorkOrderPriority, WorkOrderStatus
} from '../../api/generated/work-orders-api';
import { WorkOrderFacade } from '../../core/work-order.facade';
import { AuthService } from '../../core/auth.service';
import { formatDateTimeLocal } from '../../core/date-time';
import { WorkOrderDetailComponent } from './work-order-detail.component';

describe('WorkOrderDetailComponent', () => {
  const get = vi.fn();
  const auditEvents = vi.fn();
  const update = vi.fn();
  const transition = vi.fn();
  const cancel = vi.fn();
  let component: WorkOrderDetailComponent;

  beforeEach(() => {
    vi.clearAllMocks();
    auditEvents.mockReturnValue(of([]));
    TestBed.configureTestingModule({
      providers: [
        { provide: WorkOrderFacade, useValue: { get, auditEvents, update, transition, cancel } },
        { provide: AuthService, useValue: { roles: ['Operations.Manager'] } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'work-order-id' }) } } }
      ]
    });
    component = TestBed.runInInjectionContext(() => new WorkOrderDetailComponent());
  });

  const detail = (
    version = 'AAAAAAAAAAA=',
    status = WorkOrderStatus.Planned,
    assignee?: string,
    dueAt = new Date('2026-08-04T08:00:00Z')
  ) => new WorkOrderDetail({
    id: 'work-order-id',
    reference: 'WO-1',
    site: 'Demo Site',
    summary: 'Inspect lift',
    priority: WorkOrderPriority.Urgent,
    status,
    dueAt,
    createdAt: new Date('2026-08-03T08:00:00Z'),
    updatedAt: new Date('2026-08-03T08:00:00Z'),
    assignee,
    version
  });

  it('loads work-order detail and audit history', () => {
    const item = detail();
    const events = [new WorkOrderAuditEventItem({
      id: 'evt-1',
      workOrderId: 'work-order-id',
      eventType: WorkOrderAuditEventType.StatusChanged,
      fromStatus: WorkOrderStatus.Planned,
      toStatus: WorkOrderStatus.Dispatched,
      actorDisplayName: 'Lea Müller',
      occurredAt: new Date('2026-08-03T09:00:00Z')
    })];
    get.mockReturnValue(of(item));
    auditEvents.mockReturnValue(of(events));

    component.ngOnInit();

    expect(get).toHaveBeenCalledWith('work-order-id');
    expect(auditEvents).toHaveBeenCalledWith('work-order-id');
    expect(component.item()).toBe(item);
    expect(component.auditEvents()).toEqual(events);
    expect(component.loading()).toBe(false);
  });

  it('represents a not-found response separately', () => {
    get.mockReturnValue(throwError(() => new ApiException('Not found', 404, '{}', {}, null)));
    component.ngOnInit();
    expect(component.notFound()).toBe(true);
    expect(component.error()).toBeNull();
    expect(component.item()).toBeNull();
  });

  it('preserves the exact UTC dueAt instant when editing another field', () => {
    const originalDueAt = new Date('2026-07-15T07:30:00.000Z');
    get.mockReturnValue(of(detail('AAAAAAAAAAA=', WorkOrderStatus.Planned, undefined, originalDueAt)));
    update.mockReturnValue(of(detail('AQAAAAAAAAA=', WorkOrderStatus.Planned, undefined, originalDueAt)));

    component.ngOnInit();
    expect(component.form.controls.dueAt.value).toBe(formatDateTimeLocal(originalDueAt));

    component.form.patchValue({ summary: 'Updated lift' });
    component.save();

    const sentRequest = update.mock.calls[0][1];
    expect(sentRequest.dueAt.toISOString()).toBe('2026-07-15T07:30:00.000Z');
    expect(sentRequest.summary).toBe('Updated lift');
    expect(sentRequest.version).toBe('AAAAAAAAAAA=');
    expect(component.item()?.version).toBe('AQAAAAAAAAA=');
    expect(component.saving()).toBe(false);
  });

  it('requires an assignee when editing an active work order', () => {
    get.mockReturnValue(of(detail('AAAAAAAAAAA=', WorkOrderStatus.Dispatched, 'Lea Müller')));
    component.ngOnInit();

    component.form.patchValue({ assignee: '' });
    component.save();

    expect(component.form.controls.assignee.hasError('required')).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps the loaded work order visible when a mutation fails with a validation error', () => {
    const loaded = detail();
    get.mockReturnValue(of(loaded));
    update.mockReturnValue(throwError(() => new ApiException('Bad request', 400,
      JSON.stringify({ detail: 'Invalid work-order operation', errors: { Summary: ['Summary is too short.'] } }), {}, null)));

    component.ngOnInit();
    component.save();

    expect(component.item()).toBe(loaded);
    expect(component.error()).toBe('Invalid work-order operation');
    expect(component.form.controls.summary.getError('server')).toBe('Summary is too short.');
  });

  it('prevents duplicate edits while saving', () => {
    const pending = new Subject<WorkOrderDetail>();
    get.mockReturnValue(of(detail()));
    update.mockReturnValue(pending);
    component.ngOnInit();
    component.save();
    component.save();
    expect(component.saving()).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('requires an assignee to dispatch and refreshes audit history after transition', () => {
    get.mockReturnValue(of(detail()));
    transition.mockReturnValue(of(detail('AgAAAAAAAAA=', WorkOrderStatus.Dispatched, 'Noah Frei')));
    component.ngOnInit();

    component.advance();
    expect(component.transition.controls.assignee.hasError('required')).toBe(true);
    expect(transition).not.toHaveBeenCalled();

    component.transition.controls.assignee.setValue('Noah Frei');
    component.advance();

    expect(transition).toHaveBeenCalledWith('work-order-id', expect.objectContaining({
      targetStatus: WorkOrderStatus.Dispatched,
      assignee: 'Noah Frei',
      version: 'AAAAAAAAAAA='
    }));
    expect(component.item()?.status).toBe(WorkOrderStatus.Dispatched);
    expect(auditEvents).toHaveBeenCalledTimes(2);
  });

  it('requires a cancellation reason', () => {
    get.mockReturnValue(of(detail()));
    component.ngOnInit();
    component.cancel();
    expect(component.cancellationForm.invalid).toBe(true);
    expect(component.cancellation.hasError('required')).toBe(true);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('allows a Manager to cancel, marks order closed, and refreshes audit history', () => {
    get.mockReturnValue(of(detail()));
    cancel.mockReturnValue(of(detail('AwAAAAAAAAA=', WorkOrderStatus.Cancelled)));
    component.ngOnInit();
    component.cancellation.setValue('No longer required');
    expect(component.cancellationForm.valid).toBe(true);
    component.cancel();

    expect(cancel).toHaveBeenCalledWith('work-order-id', expect.objectContaining({
      reason: 'No longer required',
      version: 'AAAAAAAAAAA='
    }));
    expect(component.item()?.status).toBe(WorkOrderStatus.Cancelled);
    expect(component.isOpen()).toBe(false);
    expect(auditEvents).toHaveBeenCalledTimes(2);
  });

  it('shows a conflict and reloads the latest version', () => {
    get.mockReturnValueOnce(of(detail())).mockReturnValueOnce(of(detail('BAAAAAAAAAA=')));
    update.mockReturnValue(throwError(() => new ApiException('Conflict', 409,
      JSON.stringify({ detail: 'Reload the work order.' }), {}, null)));
    component.ngOnInit();
    component.save();
    expect(component.conflict()).toBe(true);
    expect(component.error()).toBeNull();
    component.load();
    expect(component.conflict()).toBe(false);
    expect(component.item()?.version).toBe('BAAAAAAAAAA=');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('renders chronological audit history and keeps detail visible on inline mutation errors', () => {
    get.mockReturnValue(of(detail('AAAAAAAAAAA=', WorkOrderStatus.Dispatched, 'Lea Müller')));
    auditEvents.mockReturnValue(of([new WorkOrderAuditEventItem({
      id: 'evt-1',
      workOrderId: 'work-order-id',
      eventType: WorkOrderAuditEventType.StatusChanged,
      fromStatus: WorkOrderStatus.Planned,
      toStatus: WorkOrderStatus.Dispatched,
      actorDisplayName: 'Noah Frei',
      occurredAt: new Date('2026-08-03T09:00:00Z')
    })]));
    update.mockReturnValue(throwError(() => new ApiException('Bad request', 400,
      JSON.stringify({ detail: 'Server rejected update' }), {}, null)));

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [WorkOrderDetailComponent],
      providers: [
        provideRouter([]),
        { provide: WorkOrderFacade, useValue: { get, auditEvents, update, transition, cancel } },
        { provide: AuthService, useValue: { roles: ['Operations.Manager'] } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'work-order-id' }) } } }
      ]
    });

    const fixture = TestBed.createComponent(WorkOrderDetailComponent);
    fixture.detectChanges();

    const initialText = fixture.nativeElement.textContent as string;
    expect(initialText).toContain('Audit history');
    expect(initialText).toContain('Noah Frei');
    expect(initialText).toContain('Planned → Dispatched');

    fixture.componentInstance.save();
    fixture.detectChanges();

    const errorText = fixture.nativeElement.textContent as string;
    expect(errorText).toContain('Inspect lift');
    expect(errorText).toContain('Server rejected update');
  });
});
