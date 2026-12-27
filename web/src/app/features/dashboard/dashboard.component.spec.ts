import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WorkOrderListItem, WorkOrderListItemPagedResult, WorkOrderPriority, WorkOrderStatus, WorkOrderSummary
} from '../../api/generated/work-orders-api';
import { AuthService } from '../../core/auth.service';
import { WorkOrderFacade } from '../../core/work-order.facade';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  const list = vi.fn();
  const summary = vi.fn();
  let component: DashboardComponent;

  const createComponent = (roles: string[] = ['Operations.Dispatcher']) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: WorkOrderFacade, useValue: { list, summary } },
        { provide: AuthService, useValue: { roles, displayName: 'Lea Müller', initials: 'LM', logout: vi.fn() } }
      ]
    });
    return TestBed.runInInjectionContext(() => new DashboardComponent());
  };

  beforeEach(() => {
    vi.clearAllMocks();
    component = createComponent();
  });

  it('loads server-side aggregate summary separately from the paginated queue', () => {
    summary.mockReturnValue(of(new WorkOrderSummary({
      plannedCount: 9,
      activeCount: 14,
      blockedCount: 2,
      slaAtRiskCount: 5,
      completedCount: 31,
      cancelledCount: 4,
      openSiteCount: 6,
      totalCount: 58
    })));
    list.mockReturnValue(of(new WorkOrderListItemPagedResult({
      items: [new WorkOrderListItem({ id: 'wo-1', reference: 'WO-1', status: WorkOrderStatus.InProgress, priority: WorkOrderPriority.Critical, isSlaRisk: true })],
      page: 1,
      pageSize: 6,
      totalCount: 58,
      totalPages: 10
    })));

    component.ngOnInit();

    expect(component.summary()?.activeCount).toBe(14);
    expect(component.summary()?.slaAtRiskCount).toBe(5);
    expect(component.summary()?.openSiteCount).toBe(6);
    expect(component.orders()).toHaveLength(1);
    expect(component.totalCount()).toBe(58);
    expect(component.headline()).toBe('5 orders at SLA risk.');
    expect(component.lastSyncedAt()).not.toBeNull();
  });

  it('keeps database-wide summary metrics stable when toggling queue filters', () => {
    summary.mockReturnValue(of(new WorkOrderSummary({
      plannedCount: 4,
      activeCount: 11,
      blockedCount: 1,
      slaAtRiskCount: 3,
      completedCount: 10,
      cancelledCount: 2,
      openSiteCount: 5,
      totalCount: 27
    })));
    list
      .mockReturnValueOnce(of(new WorkOrderListItemPagedResult({ items: [], page: 1, pageSize: 6, totalCount: 27, totalPages: 5 })))
      .mockReturnValueOnce(of(new WorkOrderListItemPagedResult({ items: [], page: 1, pageSize: 6, totalCount: 3, totalPages: 1 })));

    component.ngOnInit();
    component.setFilter('At risk');

    expect(summary).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenLastCalledWith({ pageSize: 6, slaRisk: true });
    expect(component.summary()?.activeCount).toBe(11);
    expect(component.totalCount()).toBe(3);
  });

  it('surfaces queue and summary errors independently with retry', () => {
    summary.mockReturnValueOnce(throwError(() => new Error('summary down')))
      .mockReturnValueOnce(of(new WorkOrderSummary({ activeCount: 2, slaAtRiskCount: 0, plannedCount: 1, blockedCount: 0, completedCount: 0, cancelledCount: 0, openSiteCount: 2, totalCount: 3 })));
    list.mockReturnValueOnce(throwError(() => new Error('list down')))
      .mockReturnValueOnce(of(new WorkOrderListItemPagedResult({ items: [], page: 1, pageSize: 6, totalCount: 0, totalPages: 0 })));

    component.ngOnInit();
    expect(component.summaryError()).toBe('Operational summary metrics could not be loaded.');
    expect(component.error()).toBe('Work-order queue could not be loaded.');

    component.load();
    expect(component.summaryError()).toBeNull();
    expect(component.error()).toBeNull();
    expect(component.headline()).toBe('2 active work orders.');
  });

  it('gates create action visibility by dispatcher or manager role', () => {
    const viewerDashboard = createComponent(['Operations.Viewer']);
    expect(viewerDashboard.canDispatch).toBe(false);
    expect(component.canDispatch).toBe(true);
  });

  it('renders real aggregate counts and working links without hardcoded mock metrics', () => {
    summary.mockReturnValue(of(new WorkOrderSummary({
      plannedCount: 3,
      activeCount: 5,
      blockedCount: 1,
      slaAtRiskCount: 2,
      completedCount: 12,
      cancelledCount: 1,
      openSiteCount: 3,
      totalCount: 21
    })));
    list.mockReturnValue(of(new WorkOrderListItemPagedResult({
      items: [new WorkOrderListItem({
        id: 'wo-1',
        reference: 'WO-101',
        site: 'Zürich HB',
        summary: 'Inspect platform lift',
        status: WorkOrderStatus.InProgress,
        priority: WorkOrderPriority.Critical,
        dueAt: new Date('2026-08-04T08:00:00Z'),
        isSlaRisk: true
      })],
      page: 1,
      pageSize: 6,
      totalCount: 21,
      totalPages: 4
    })));

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        { provide: WorkOrderFacade, useValue: { list, summary } },
        { provide: AuthService, useValue: { roles: ['Operations.Dispatcher'], displayName: 'Lea Müller', initials: 'LM', logout: vi.fn() } }
      ]
    });

    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('WO-101');
    expect(text).toContain('Across 3 open sites');
    expect(text).toContain('12 completed total');
    expect(text).toContain('Queue / showing 1 of 21');
    expect(text).not.toContain('08:42 CET');
    expect(text).not.toContain('02 August');
    expect(text).not.toContain('7/12');
    expect(text).not.toContain('58%');
    expect(text).not.toContain('94%');
    expect(text).not.toContain('Field teams');
    expect(fixture.nativeElement.querySelector('a.order-row')?.getAttribute('href')).toBe('/work-orders/wo-1');
  });
});
