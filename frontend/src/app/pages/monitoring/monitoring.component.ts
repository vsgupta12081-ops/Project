import { Component, OnDestroy, OnInit, ElementRef, ViewChild, signal } from '@angular/core';
import { DecimalPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Chart, registerables } from 'chart.js';
import { LiveService } from '../../core/live.service';
import { ApiService } from '../../core/api.service';
import { IconComponent } from '../../core/icons';

Chart.register(...registerables);

@Component({
  selector: 'app-monitoring',
  standalone: true,
  imports: [DecimalPipe, DatePipe, RouterLink, IconComponent],
  template: `
  <div class="row" style="justify-content:space-between;flex-wrap:wrap">
    <div>
      <h1 class="page-title">Live Monitoring</h1>
      <p class="page-sub">Real-time pipeline telemetry streamed over WebSocket.</p>
    </div>
    <div class="row">
      <span class="badge" [class.green]="live.connected()" [class.red]="!live.connected()">
        <span class="live-dot" [style.background]="live.connected() ? 'var(--green)' : 'var(--red)'"></span>
        {{ live.connected() ? 'Connected' : 'Reconnecting…' }}
      </span>
      <a class="btn btn-sm" routerLink="/simulator"><app-icon name="flask-conical" [size]="13" /> Simulator</a>
    </div>
  </div>

  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi blue"><div class="label">Throughput</div>
      <div class="value">{{ live.throughputSeries().at(-1) ?? '–' }}</div>
      <div class="delta muted">records / min</div><div class="ic"><app-icon name="activity" /></div></div>
    <div class="card kpi green"><div class="label">Processed</div>
      <div class="value">{{ live.metrics().processed | number }}</div>
      <div class="delta muted">{{ live.metrics().pipeline || 'pipeline' }}</div><div class="ic"><app-icon name="database" /></div></div>
    <div class="card kpi yellow"><div class="label">Latency p50</div>
      <div class="value">{{ live.metrics().latencyMs }}<small class="muted" style="font-size:14px"> ms</small></div>
      <div class="delta muted">{{ live.metrics().duplicates }} duplicates</div><div class="ic"><app-icon name="clock" /></div></div>
    <div class="card kpi red"><div class="label">Quarantined</div>
      <div class="value">{{ live.metrics().quarantined | number }}</div>
      <div class="delta muted">{{ live.metrics().bad }} bad records</div><div class="ic"><app-icon name="package-x" /></div></div>
  </div>

  <div class="grid" style="grid-template-columns: 1.5fr 1fr; gap:16px" class="resp2">
    <div class="card">
      <strong>Live throughput &amp; latency</strong>
      <div style="height:280px;margin-top:12px;position:relative"><canvas #liveChart></canvas></div>
    </div>
    <div class="card">
      <strong>Live event stream</strong>
      <div style="max-height:280px;overflow:auto;margin-top:10px;display:flex;flex-direction:column;gap:8px">
        @for (e of live.events().slice(0, 40); track e.ts + '-' + $index) {
          <div class="row" style="justify-content:space-between;font-size:12px;padding:8px 10px;border:1px solid var(--border);border-radius:9px">
            <div class="row" style="gap:8px;min-width:0">
              <span class="badge" [class.blue]="e.topic==='record'" [class.yellow]="e.topic==='incident'" [class.red]="e.topic==='fault'" [class.green]="e.topic==='approval'" [class.gray]="!['record','incident','fault','approval'].includes(e.topic)">{{ e.topic }}</span>
              <span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px">{{ summarize(e) }}</span>
            </div>
            <span class="muted" style="font-size:10px;flex-shrink:0">{{ e.ts | date:'HH:mm:ss' }}</span>
          </div>
        } @empty {
          <div class="empty" style="padding:30px"><app-icon name="activity" /><div>Waiting for events…</div></div>
        }
      </div>
    </div>
  </div>
  `,
  styles: [`@media (max-width: 1000px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class MonitoringComponent implements OnInit, OnDestroy {
  @ViewChild('liveChart') chartRef!: ElementRef<HTMLCanvasElement>;
  private chart?: Chart;
  private timer?: any;

  constructor(public live: LiveService) {}

  summarize(e: any): string {
    const p = e.payload || {};
    if (e.topic === 'record') return `${p.id || ''} ${p.customer || ''} ${p.amount ?? ''}`.trim() || 'record';
    if (e.topic === 'metrics') return `${p.processed ?? ''} processed`;
    return JSON.stringify(p).slice(0, 80);
  }

  ngOnInit() {
    this.live.connect();
    this.timer = setInterval(() => this.updateChart(), 1000);
    setTimeout(() => this.buildChart(), 300);
  }

  private buildChart() {
    const el = this.chartRef?.nativeElement;
    if (!el) return;
    const css = getComputedStyle(document.documentElement);
    const dim = css.getPropertyValue('--text-dim').trim() || '#8b96b8';
    this.chart = new Chart(el, {
      type: 'line',
      data: { labels: [], datasets: [
        { label: 'Throughput (rec/min)', data: [], borderColor: '#4f7cff', backgroundColor: 'rgba(79,124,255,.12)', fill: true, tension: .35, yAxisID: 'y', pointRadius: 0 },
        { label: 'Latency (ms)', data: [], borderColor: '#eab308', tension: .35, yAxisID: 'y1', pointRadius: 0 },
      ]},
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { labels: { color: dim, boxWidth: 10 } } },
        scales: {
          x: { display: false },
          y: { ticks: { color: dim }, grid: { color: 'rgba(128,140,190,.08)' } },
          y1: { position: 'right', ticks: { color: dim }, grid: { display: false } },
        },
      },
    });
  }

  private updateChart() {
    if (!this.chart) { this.buildChart(); return; }
    const t = this.live.throughputSeries(), l = this.live.latencySeries();
    const labels = t.map((_, i) => i);
    this.chart.data.labels = labels;
    this.chart.data.datasets[0].data = t;
    this.chart.data.datasets[1].data = l;
    this.chart.update('none');
  }

  ngOnDestroy() { clearInterval(this.timer); this.chart?.destroy(); }
}
