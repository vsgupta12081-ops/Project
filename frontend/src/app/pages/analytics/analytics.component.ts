import { Component, OnInit, effect, inject } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Chart, registerables } from 'chart.js';
import { ApiService } from '../../core/api.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

Chart.register(...registerables);

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [DatePipe, DecimalPipe, IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">Analytics</h1>
  <p class="page-sub">Analytics for your active source.</p>

  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {

  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi green"><div class="label">Total records</div><div class="value">{{ total | number }}</div><div class="ic"><app-icon name="database" /></div></div>
    <div class="card kpi yellow"><div class="label">Incidents (30d)</div><div class="value">{{ incidents.length }}</div><div class="ic"><app-icon name="alert-triangle" /></div></div>
    <div class="card kpi blue"><div class="label">Repairs applied</div><div class="value">{{ repairs }}</div><div class="ic"><app-icon name="wrench" /></div></div>
    <div class="card kpi red"><div class="label">Quarantined</div><div class="value">{{ quarantine }}</div><div class="ic"><app-icon name="package-x" /></div></div>
  </div>

  <div class="grid" style="grid-template-columns: 1.5fr 1fr; gap:16px" class="resp2">
    <div class="card"><strong>Throughput trend</strong><div style="height:240px;margin-top:10px;position:relative"><canvas id="tChart"></canvas></div></div>
    <div class="card"><strong>Incidents by type</strong><div style="height:240px;margin-top:10px;position:relative"><canvas id="iChart"></canvas></div></div>
  </div>

  <div class="card" style="margin-top:16px">
    <strong>Pipeline comparison</strong>
    <table class="table" style="margin-top:10px">
      <tr><th>Pipeline</th><th>Status</th><th>Processed</th><th>Quarantined</th><th>Created</th></tr>
      @for (p of pipes; track p.id) {
        <tr><td>{{ p.name }}</td>
          <td><span class="badge" [class.green]="p.status==='running'" [class.gray]="p.status==='stopped'">{{ p.status }}</span></td>
          <td>{{ p.records_processed | number }}</td><td>{{ p.records_quarantined | number }}</td>
          <td class="muted" style="font-size:12px">{{ p.created_at | date:'MMM d' }}</td></tr>
      } @empty { <tr><td colspan="5" class="muted">No pipelines</td></tr> }
    </table>
  </div>
  }
  `,
  styles: [`@media (max-width: 1000px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class AnalyticsComponent implements OnInit {
  pipes: any[] = []; incidents: any[] = []; audit: any[] = [];
  quarantine = 0; repairs = 0; total = 0;
  src = inject(SourceService);
  constructor(private api: ApiService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  ngOnInit() { this.src.load().then(() => this.load()); }
  load() {
    this.api.get<any[]>('/pipelines' + this.src.q()).subscribe(p => { this.pipes = p; this.total = p.reduce((s, x) => s + x.records_processed, 0); });
    this.api.get<any[]>('/incidents' + this.src.q()).subscribe(i => (this.incidents = i));
    this.api.get<any[]>('/audit' + this.src.q()).subscribe(a => { this.audit = a; this.repairs = a.filter(x => x.action?.startsWith('repair.')).length; });
    this.api.get<any[]>('/quarantine' + this.src.q()).subscribe(q => (this.quarantine = q.length));
    this.api.get<any>('/metrics/history' + this.src.q()).subscribe(() => setTimeout(() => this.draw(), 50));
  }
  private draw() {
    const histP = document.getElementById('tChart') as HTMLCanvasElement;
    const incC = document.getElementById('iChart') as HTMLCanvasElement;
    const dim = getComputedStyle(document.documentElement).getPropertyValue('--text-dim').trim() || '#8b96b8';
    const byType = new Map<string, number>();
    this.incidents.forEach(i => byType.set(i.type, (byType.get(i.type) || 0) + 1));
    const labels = [...byType.keys()], vals = [...byType.values()];
    if (histP) new Chart(histP, { type: 'bar',
      data: { labels: this.pipes.map(p => p.name), datasets: [{ data: this.pipes.map(p => p.records_processed), backgroundColor: 'rgba(79,124,255,.7)', borderRadius: 6 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { ticks: { color: dim }, grid: { display: false } }, y: { ticks: { color: dim }, grid: { color: 'rgba(128,140,190,.08)' } } } } });
    if (incC) new Chart(incC, { type: 'doughnut',
      data: { labels, datasets: [{ data: vals, backgroundColor: ['#eab308', '#ef4444', '#4f7cff', '#7c5cff', '#22c55e', '#3b82f6'] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: dim, boxWidth: 10 } } } } });
  }
}
