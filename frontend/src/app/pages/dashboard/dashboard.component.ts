import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, ElementRef, ViewChild, effect, inject } from '@angular/core';
import { signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Chart, registerables } from 'chart.js';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
import { IconComponent } from '../../core/icons';
import { ToastService } from '../../core/toast.service';

Chart.register(...registerables);

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, IconComponent, DatePipe],
  template: `
  <h1 class="page-title">Dashboard</h1>
  <p class="page-sub">Everything below is about your active data source.</p>

  @if (showStart() && !src.active()) {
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
          <div style="font-weight:700;margin-top:8px">Watch live data</div>
          <div class="muted" style="font-size:12px">API / stream events in real time</div>
        </a>
        <a class="card" routerLink="/simulator" style="text-align:center;padding:20px;text-decoration:none">
          <app-icon name="flask-conical" [size]="26" />
          <div style="font-weight:700;margin-top:8px">Try failure simulator</div>
          <div class="muted" style="font-size:12px">Inject a fault, watch it heal</div>
        </a>
      </div>
    </div>
  }

  <!-- active source pipeline table -->
  @if (src.active(); as a) {
    <div class="card" style="margin-bottom:16px">
      <div class="row" style="justify-content:space-between;margin-bottom:10px">
        <strong>Active source</strong>
        <span class="badge" [class.green]="a.status !== 'stopped'" [class.gray]="a.status === 'stopped'">{{ a.status === 'stopped' ? 'Stopped' : 'Running' }}</span>
      </div>
      <table class="table" style="font-size:13px">
        <tr><th>Name</th><th>Type</th><th>Status</th><th>Rows / events</th><th>Last incident</th><th>Last recovery</th></tr>
        <tr>
          <td><strong>{{ a.name }}</strong></td>
          <td><span class="badge blue">{{ src.typeLabel(a.type) }}</span></td>
          <td><span class="badge" [class.green]="status() === 'healthy'" [class.yellow]="status() === 'degraded'" [class.red]="status() === 'down'"><span class="live-dot"></span> {{ status() }}</span></td>
          <td>{{ fmt(dash?.recordsProcessed ?? a.rows) }}</td>
          <td class="muted" style="font-size:12px">{{ dash?.lastIncidentAt ? (dash.lastIncidentAt | date:'MMM d, HH:mm') : 'none' }}</td>
          <td class="muted" style="font-size:12px">{{ dash?.lastRecovery ? dash.lastRecovery.detail : 'none yet' }}</td>
        </tr>
      </table>
      @if (a.type === 'file' && a.quality != null) {
        <div class="muted" style="font-size:12px;margin-top:8px">File quality score: <strong [style.color]="a.quality >= 80 ? 'var(--green)' : a.quality >= 50 ? 'var(--yellow)' : 'var(--red)'">{{ a.quality }}/100</strong> — see Data Quality for details.</div>
      }
    </div>
  } @else {
    <div class="card" style="margin-bottom:16px">
      <strong>No active source</strong>
      <p class="muted" style="margin:8px 0 12px;font-size:13px">Upload a CSV/Excel/JSON file, send events to <code>/api/ingest</code>, or start the simulator — then pick it in the top bar. Everything on this dashboard will follow that source.</p>
      <div class="row" style="gap:10px">
        <a class="btn btn-primary btn-sm" routerLink="/csv-analyzer"><app-icon name="upload" [size]="14" /> Upload a CSV</a>
        <a class="btn btn-sm" routerLink="/simulator"><app-icon name="flask-conical" [size]="14" /> Load a sample stream</a>
      </div>
    </div>
  }

  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi green">
      <div class="label">Pipelines</div><div class="value">{{ src.active() ? 1 : (dash?.pipelines?.length ?? '–') }}</div>
      <div class="delta muted">{{ src.active() ? 'your active source' : runningCount() + ' running' }}</div>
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
      <div class="delta muted">{{ src.active() ? src.typeLabel(src.active()!.type) + ' source' : 'no source' }}</div>
      <div class="ic"><app-icon name="shield-check" /></div>
    </div>
  </div>

  <!-- what am I looking at -->
  <div class="card" style="margin-bottom:16px;padding:12px 16px">
    <details>
      <summary style="cursor:pointer;font-size:13px;font-weight:600"><app-icon name="help-circle" [size]="14" /> What am I looking at?</summary>
      <p class="muted" style="font-size:12px;margin:8px 0 0">
        KPIs count only your <strong>active source</strong> (chosen in the top bar). "Open Incidents" are unresolved problems found in that data;
        "Records Processed" is rows for a file or events received for a stream; "Quarantined" are bad records set aside for review;
        "Approvals pending" are risky fixes waiting for your decision on the Auto Recovery page. Charts show activity for this source only.
      </p>
    </details>
  </div>

  <div class="grid" style="grid-template-columns: 1.6fr 1fr; gap:16px" class="resp">
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <strong>Activity — {{ src.active()?.name || 'all sources' }}</strong>
        <span class="muted" style="font-size:12px"><span class="live-dot"></span> live</span>
      </div>
      <div style="height:260px;position:relative"><canvas #chart></canvas></div>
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
  src = inject(SourceService);
  private api = inject(ApiService);
  private toast = inject(ToastService);

  constructor() {
    // reload everything when the active source changes
    effect(() => {
      this.src.activeId();
      if (this.src.loaded()) { this.chart?.destroy(); this.chart = undefined; this.load(); }
    });
  }

  fmt(n?: number) { return n == null ? '–' : n.toLocaleString(); }
  runningCount() { return this.dash?.pipelines?.filter((p: any) => p.status === 'running').length ?? 0; }

  load() {
    const q = this.src.q();
    this.api.get<any>('/dashboard' + q).subscribe(d => { this.dash = d; this.refreshStatus(); });
    this.api.get<any[]>('/incidents' + q).subscribe(i => (this.incidents = i));
    this.api.get<any[]>('/metrics/history' + q).subscribe(pts => this.buildChart(pts));
  }

  ngOnInit() {
    this.src.load().then(() => this.load());
    this.ws = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws');
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.topic === 'incident' || msg.topic === 'pipeline' || msg.topic === 'approval' || msg.topic === 'source') {
          this.load();
        }
      } catch { /* ignore */ }
    };
  }
  private refreshStatus() {
    const open = this.dash?.openIncidents || 0;
    const stopped = this.dash?.pipelines?.every((p: any) => p.status === 'stopped');
    this.status.set(stopped && this.src.active() ? 'down' : open > 0 ? 'degraded' : 'healthy');
  }
  private buildChart(pts: any[]) {
    if (!this.chartRef?.nativeElement) return;
    const labels = pts.map(p => String(p.t).length > 8 ? new Date(p.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : p.t);
    this.chart = new Chart(this.chartRef.nativeElement, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Findings / events', data: pts.map(p => p.throughput), borderColor: '#4f7cff', backgroundColor: 'rgba(79,124,255,.12)', fill: true, tension: .35, yAxisID: 'y' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#8b96b8', boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: '#8b96b8', maxTicksLimit: 8 }, grid: { color: 'rgba(128,140,190,.08)' } },
          y: { position: 'left', ticks: { color: '#8b96b8' }, grid: { color: 'rgba(128,140,190,.08)' } },
        },
      },
    });
  }
  ngOnDestroy() { this.chart?.destroy(); this.ws?.close(); }
}
