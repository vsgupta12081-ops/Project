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
              <button class="btn btn-sm" style="margin-top:6px;padding:3px 8px" [disabled]="explaining() === i.id"
                (click)="explain(i)">
                {{ explaining() === i.id ? 'Thinking…' : (explanations()[i.id] ? 'Hide AI explanation' : 'Show AI explanation') }}
              </button>
              @if (expanded() === i.id) {
                @if (explanations()[i.id]; as ex) {
                  <div style="margin-top:8px;padding:10px;border-left:3px solid var(--primary);background:var(--bg-soft);border-radius:0 8px 8px 0;font-size:12px;white-space:pre-wrap">{{ ex }}</div>
                } @else if (i.detail) {
                  <div style="margin-top:8px;padding:10px;border-left:3px solid var(--primary);background:var(--bg-soft);border-radius:0 8px 8px 0;font-size:12px;white-space:pre-wrap">{{ i.detail }}</div>
                }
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
  explaining = signal<number | null>(null);
  explanations = signal<Record<number, string>>({});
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
  explain(i: any) {
    if (this.expanded() === i.id) { this.expanded.set(null); return; }
    this.expanded.set(i.id);
    if (this.explanations()[i.id] || this.explaining() !== null) return;
    this.explaining.set(i.id);
    this.api.post<{ explanation: string; recommendation?: string }>('/ai/explain', {
      incidentId: i.id,
      prompt: `Explain this incident: "${i.title}" — ${i.detail || ''}. Give root cause and suggested fix.`,
    }, 20000).subscribe({
      next: r => {
        this.explanations.update(m => ({ ...m, [i.id]: r.explanation || r.recommendation || 'No explanation available.' }));
        this.explaining.set(null);
      },
      error: () => { this.explaining.set(null); this.toast.err('AI explanation unavailable'); },
    });
  }
  resolve(i: any) {
    this.api.post(`/incidents/${i.id}/resolve`).subscribe(() => { this.toast.ok('Incident resolved'); this.load(); });
  }
  ngOnDestroy() { clearInterval(this.timer); }
}
