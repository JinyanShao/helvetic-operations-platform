import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent)
  },
  {
    path: 'work-orders',
    loadComponent: () => import('./features/work-orders/work-order-list.component').then(m => m.WorkOrderListComponent)
  },
  {
    path: 'work-orders/new',
    loadComponent: () => import('./features/work-orders/work-order-form.component').then(m => m.WorkOrderFormComponent)
  },
  {
    path: 'work-orders/:id',
    loadComponent: () => import('./features/work-orders/work-order-detail.component').then(m => m.WorkOrderDetailComponent)
  },
  { path: '**', redirectTo: '' }
];
