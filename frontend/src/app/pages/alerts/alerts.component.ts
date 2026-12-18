import { Component, OnDestroy, OnInit, effect, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-alerts',
  standalone: true,
  imports: [DatePipe, IconComponent, EmptyStateComponent],
  template: `
  <div class="row" style="justify-content:space-between">
    <div>
      <h1 class="page-title">Alerts</h1>
      <p class="page-sub">Notifications for your active source — webhook delivery when WEBHOOK_URL is configured.</p>
    </div>
    <button class="btn btn-sm" (click)="markAll()"><app-icon name="check-circle" [size]="13" /> Mark all read</button>
  </div>

  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {
  <div class="card">
    @if (!alerts.length) {
      <div class="empty"><app-icon name="bell" /><div>No alerts yet</div></div>
    } @else {
      <div style="display:flex;flex-direction:column;gap:8px">
        @for (a of alerts; track a.id) {
          <div class="row" style="justify-content:space-between;padding:12px;border:1px solid var(--border);border-radius:10px"
               [style.opacity]="a.read ? '.55' : '1'">
            <div class="row" style="gap:12px;align-items:flex-start">
              <span class="badge" [class.red]="a.level==='error'" [class.yellow]="a.level==='warning'" [class.blue]="a.level==='info'">{{ a.level }}</span>
              <div>
                <div style="font-size:13px;font-weight:600">{{ a.title }}</div>
                @if (a.message) { <div class="muted" style="font-size:12px;margin-top:2px">{{ a.message }}</div> }
                <div class="muted" style="font-size:11px;margin-top:4px">{{ a.created_at | date:'MMM d, HH:mm:ss' }}</div>
              </div>
            </div>
            @if (!a.read) { <button class="btn btn-sm" (click)="read(a)">Mark read</button> }
          </div>
        }
      </div>
    }
  </div>
  }
  `,
})
export class AlertsComponent implements OnInit, OnDestroy {
  alerts: any[] = [];
  private timer: any;
  src = inject(SourceService);
  constructor(private api: ApiService, private toast: ToastService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  ngOnInit() { this.src.load().then(() => this.load()); this.timer = setInterval(() => this.load(), 8000); }
  load() { this.api.get<any[]>('/alerts' + this.src.q()).subscribe(a => (this.alerts = a)); }
  read(a: any) { this.api.post(`/alerts/${a.id}/read`).subscribe(() => this.load()); }
  markAll() {
    this.alerts.filter(a => !a.read).forEach(a => this.api.post(`/alerts/${a.id}/read`).subscribe());
    this.toast.ok('All alerts marked read');
  }
  ngOnDestroy() { clearInterval(this.timer); }
}
