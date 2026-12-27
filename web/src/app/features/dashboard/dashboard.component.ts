import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, finalize, of, Subject, switchMap } from 'rxjs';
import { WorkOrderListItem, WorkOrderStatus, WorkOrderSummary } from '../../api/generated/work-orders-api';
import { AuthService } from '../../core/auth.service';
import { WorkOrderFacade } from '../../core/work-order.facade';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly workOrders = inject(WorkOrderFacade);
  private readonly destroyRef = inject(DestroyRef);
  private readonly queueReload = new Subject<'All' | 'At risk'>();

  readonly today = new Date();
  readonly canDispatch = this.auth.roles.some(role => role === 'Operations.Dispatcher' || role === 'Operations.Manager');
  readonly activeFilter = signal<'All' | 'At risk'>('All');
  readonly navOpen = signal(false);

  readonly summary = signal<WorkOrderSummary | null>(null);
  readonly summaryLoading = signal(true);
  readonly summaryError = signal<string | null>(null);

  readonly orders = signal<WorkOrderListItem[]>([]);
  readonly totalCount = signal(0);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly lastSyncedAt = signal<Date | null>(null);

  readonly headline = computed(() => {
    if (this.summaryLoading() && !this.summary()) return 'Loading live queue.';
    const current = this.summary();
    if (!current) return 'Overview unavailable.';
    if ((current.slaAtRiskCount ?? 0) > 0) {
      const count = current.slaAtRiskCount ?? 0;
      return `${count} ${count === 1 ? 'order' : 'orders'} at SLA risk.`;
    }
    if ((current.activeCount ?? 0) > 0) {
      const count = current.activeCount ?? 0;
      return `${count} active ${count === 1 ? 'work order' : 'work orders'}.`;
    }
    if ((current.plannedCount ?? 0) > 0) {
      const count = current.plannedCount ?? 0;
      return `${count} planned ${count === 1 ? 'order' : 'orders'} ready.`;
    }
    return 'All queues clear.';
  });

  ngOnInit(): void {
    this.queueReload.pipe(
      switchMap(filter => {
        this.loading.set(true);
        this.error.set(null);
        return this.workOrders.list({ pageSize: 6, slaRisk: filter === 'At risk' ? true : undefined }).pipe(
          finalize(() => this.loading.set(false)),
          catchError(() => {
            this.orders.set([]);
            this.totalCount.set(0);
            this.error.set('Work-order queue could not be loaded.');
            return of(null);
          })
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result => {
      if (!result) return;
      this.orders.set(result.items ?? []);
      this.totalCount.set(result.totalCount ?? 0);
      this.lastSyncedAt.set(new Date());
    });

    this.loadSummary();
    this.loadQueue();
  }

  setFilter(filter: 'All' | 'At risk'): void {
    this.activeFilter.set(filter);
    this.loadQueue();
  }

  load(): void {
    this.loadSummary();
    this.loadQueue();
  }

  loadQueue(): void {
    this.queueReload.next(this.activeFilter());
  }

  loadSummary(): void {
    this.summaryLoading.set(true);
    this.summaryError.set(null);
    this.workOrders.summary()
      .pipe(finalize(() => this.summaryLoading.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: result => {
          this.summary.set(result);
          this.lastSyncedAt.set(new Date());
        },
        error: () => {
          this.summary.set(null);
          this.summaryError.set('Operational summary metrics could not be loaded.');
        }
      });
  }

  statusLabel(status?: WorkOrderStatus): string {
    return status?.replace('InProgress', 'In progress') ?? 'Unknown';
  }
}
