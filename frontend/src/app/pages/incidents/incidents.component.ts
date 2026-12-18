import { Component, OnDestroy, OnInit, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { LiveService } from '../../core/live.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-incidents',
  standalone: true,
  imports: [DatePipe, IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">Incidents</h1>
  <p class="page-sub">Detected problems in your active source — AI explanations attached.</p>

  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {

  <div class="card">
    @if (!incidents.length) {
      <div class="empty"><app-icon name="check-circle" /><div>No incidents — all pipelines healthy</div></div>
    } @else {
      <table class="table">
        <tr><th>Incident</th><th>Type</th><th>Severity</th><th>Status</th><th>Time</th><th></th></tr>
        @for (i of incidents; track i.id) {
          <tr>
            <td>
              <div style="font-weight:600">{{ i.title }}</div>
              <button class="btn btn-sm" style="margin-top:6px;padding:3px 8px" (click)="expanded() === i.id ? expanded.set(null) : expanded.set(i.id)">
                {{ expanded() === i.id ? 'Hide AI explanation' : 'Show AI explanation' }}
              </button>
              @if (expanded() === i.id && i.detail) {
                <div style="margin-top:8px;padding:10px;border-left:3px solid var(--primary);background:var(--bg-soft);border-radius:0 8px 8px 0;font-size:12px;white-space:pre-wrap">{{ i.detail }}</div>
              }
            </td>
            <td class="muted" style="font-size:12px">{{ i.type }}</td>
            <td><span class="badge" [class.yellow]="i.severity==='warning'" [class.red]="i.severity==='critical'" [class.green]="i.severity==='info'">{{ i.severity }}</span></td>
            <td><span class="badge" [class.green]="i.status==='resolved'" [class.blue]="i.status!=='resolved'">{{ i.status }}</span></td>
            <td class="muted" style="font-size:12px;white-space:nowrap">{{ i.created_at | date:'MMM d, HH:mm' }}</td>
            <td>@if (i.status !== 'resolved') { <button class="btn btn-sm btn-success" (click)="resolve(i)">Resolve</button> }</td>
          </tr>
        }
      </table>
    }
  </div>
  }
  `,
})
export class IncidentsComponent implements OnInit {
  incidents: any[] = [];
  expanded = signal<number | null>(null);
  private timer: any;
  src = inject(SourceService);
  constructor(private api: ApiService, private live: LiveService, private toast: ToastService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  ngOnInit() {
    this.live.connect();
    this.load();
    this.timer = setInterval(() => this.load(), 8000);
  }
  load() { this.api.get<any[]>('/incidents' + this.src.q()).subscribe(i => (this.incidents = i)); }
  resolve(i: any) {
    this.api.post(`/incidents/${i.id}/resolve`).subscribe(() => { this.toast.ok('Incident resolved'); this.load(); });
  }
  ngOnDestroy() { clearInterval(this.timer); }
}
