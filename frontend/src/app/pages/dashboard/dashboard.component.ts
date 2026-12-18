import { Component, OnDestroy, OnInit, ElementRef, ViewChild } from '@angular/core';
import { signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Chart, registerables } from 'chart.js';
import { ApiService } from '../../core/api.service';
import { IconComponent } from '../../core/icons';
import { ToastService } from '../../core/toast.service';

Chart.register(...registerables);

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
  <h1 class="page-title">Dashboard</h1>
  <p class="page-sub">Live overview of your data pipelines — updates in real time.</p>

  @if (showStart()) {
    <div class="card" style="margin-bottom:16px">
      <div class="row" style="justify-content:space-between">
        <strong>Get started</strong>
        <button class="icon-btn" (click)="showStart.set(false)" title="Dismiss"><app-icon name="x" [size]="14" /></button>
      </div>
      <div class="grid g3" style="margin-top:12px">
        <a class="card" routerLink="/csv-analyzer" style="text-align:center;padding:20px;text-decoration:none">
          <app-icon name="file-spreadsheet" [size]="26" />
          <div style="font-weight:700;margin-top:8px">Upload a CSV</div>
          <div class="muted" style="font-size:12px">Instant charts &amp; quality score</div>
        </a>
        <a class="card" routerLink="/monitoring" style="text-align:center;padding:20px;text-decoration:none">
          <app-icon name="activity" [size]="26" />
          <div style="font-weight:700;margin-top:8px">Watch live pipeline</div>
          <div class="muted" style="font-size:12px">Throughput, latency &amp; events</div>
        </a>
        <a class="card" routerLink="/simulator" style="text-align:center;padding:20px;text-decoration:none">
          <app-icon name="flask-conical" [size]="26" />
          <div style="font-weight:700;margin-top:8px">Try failure &amp; recovery</div>
          <div class="muted" style="font-size:12px">Inject a fault, watch it heal</div>
        </a>
      </div>
    </div>
  }

  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi green">
      <div class="label">Pipelines</div><div class="value">{{ dash?.pipelines?.length ?? '–' }}</div>
      <div class="delta muted">{{ runningCount() }} running</div>
      <div class="ic"><app-icon name="git-branch" /></div>
    </div>
    <div class="card kpi yellow">
      <div class="label">Open Incidents</div><div class="value">{{ dash?.openIncidents ?? '–' }}</div>
      <div class="delta muted">{{ dash?.pendingApprovals ?? 0 }} approvals pending</div>
      <div class="ic"><app-icon name="alert-triangle" /></div>
    </div>
    <div class="card kpi blue">
      <div class="label">Records Processed</div><div class="value">{{ fmt(dash?.recordsProcessed) }}</div>
      <div class="delta muted">{{ dash?.quarantined ?? 0 }} quarantined</div>
      <div class="ic"><app-icon name="activity" /></div>
    </div>
    <div class="card kpi red">
      <div class="label">System Status</div><div class="value" style="font-size:22px;padding-top:6px">
        <span class="badge" [class.green]="status() === 'healthy'" [class.yellow]="status() === 'degraded'" [class.red]="status() === 'down'">
          <span class="live-dot"></span> {{ status() }}
        </span>
      </div>
      <div class="delta muted">Simulated live stream</div>
      <div class="ic"><app-icon name="shield-check" /></div>
    </div>
  </div>

  <div class="grid" style="grid-template-columns: 1.6fr 1fr; gap:16px" class="resp">
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <strong>Throughput &amp; Latency</strong>
        <span class="muted" style="font-size:12px"><span class="live-dot"></span> live</span>
      </div>
      <div style="height:260px"><canvas #chart></canvas></div>
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <strong>Recent Incidents</strong>
        <a class="btn btn-sm" routerLink="/incidents">View all</a>
      </div>
      @if (!incidents.length) {
        <div class="empty"><app-icon name="check-circle" /><div>All clear — no incidents</div></div>
      } @else {
        <div style="display:flex;flex-direction:column;gap:10px;max-height:260px;overflow:auto">
          @for (i of incidents.slice(0, 6); track i.id) {
            <div class="row" style="justify-content:space-between;padding:10px;border:1px solid var(--border);border-radius:10px">
              <div>
                <div style="font-size:13px;font-weight:600">{{ i.title }}</div>
                <div class="muted" style="font-size:11px">{{ i.created_at }}</div>
              </div>
              <span class="badge" [class.yellow]="i.severity==='warning'" [class.red]="i.severity==='critical'" [class.green]="i.status==='resolved'">{{ i.status === 'resolved' ? 'resolved' : i.severity }}</span>
            </div>
          }
        </div>
      }
    </div>
  </div>
  `,
  styles: [`@media (max-width: 1000px){ .resp{grid-template-columns:1fr !important} }`],
})
export class DashboardComponent implements OnInit, OnDestroy {
  @ViewChild('chart') chartRef!: ElementRef<HTMLCanvasElement>;
  dash: any = null;
  incidents: any[] = [];
  status = signal<'healthy' | 'degraded' | 'down'>('healthy');
  showStart = signal(true);
  private chart?: Chart;
  private ws?: WebSocket;

  constructor(private api: ApiService, private toast: ToastService) {}

  fmt(n?: number) { return n == null ? '–' : n.toLocaleString(); }
  runningCount() { return this.dash?.pipelines?.filter((p: any) => p.status === 'running').length ?? 0; }

  ngOnInit() {
    this.api.get<any>('/dashboard').subscribe(d => { this.dash = d; this.refreshStatus(); });
    this.api.get<any[]>('/incidents').subscribe(i => (this.incidents = i));
    this.api.get<any[]>('/metrics/history').subscribe(pts => this.buildChart(pts));
    this.ws = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws');
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.topic === 'incident' || msg.topic === 'pipeline' || msg.topic === 'approval') {
          this.api.get<any[]>('/incidents').subscribe(i => (this.incidents = i));
          this.api.get<any>('/dashboard').subscribe(d => { this.dash = d; this.refreshStatus(); });
        }
      } catch { /* ignore */ }
    };
  }
  private refreshStatus() {
    const open = this.dash?.openIncidents || 0;
    const stopped = this.dash?.pipelines?.every((p: any) => p.status === 'stopped');
    this.status.set(stopped ? 'down' : open > 0 ? 'degraded' : 'healthy');
  }
  private buildChart(pts: any[]) {
    if (!this.chartRef?.nativeElement) return;
    const labels = pts.map(p => new Date(p.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    this.chart = new Chart(this.chartRef.nativeElement, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Throughput (rec/min)', data: pts.map(p => p.throughput), borderColor: '#4f7cff', backgroundColor: 'rgba(79,124,255,.12)', fill: true, tension: .35, yAxisID: 'y' },
          { label: 'Latency (ms)', data: pts.map(p => p.latency), borderColor: '#eab308', tension: .35, yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#8b96b8', boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: '#8b96b8', maxTicksLimit: 8 }, grid: { color: 'rgba(128,140,190,.08)' } },
          y: { position: 'left', ticks: { color: '#8b96b8' }, grid: { color: 'rgba(128,140,190,.08)' } },
          y1: { position: 'right', ticks: { color: '#8b96b8' }, grid: { display: false } },
        },
      },
    });
  }
  ngOnDestroy() { this.chart?.destroy(); this.ws?.close(); }
}
