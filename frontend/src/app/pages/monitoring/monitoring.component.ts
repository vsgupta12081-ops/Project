import { Component, OnDestroy, OnInit, ElementRef, ViewChild, signal, inject, effect } from '@angular/core';
import { DecimalPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Chart, registerables } from 'chart.js';
import { LiveService } from '../../core/live.service';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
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

  <!-- file replay panel -->
  @if (src.active()?.type === 'file') {
    <div class="card" style="margin-bottom:16px">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:10px">
        <div>
          <strong>Replaying "{{ src.active()?.name }}" as a live stream</strong>
          <div class="muted" style="font-size:12px;margin-top:2px">
            {{ replay()?.rowsSent | number }} / {{ replay()?.totalRows | number }} rows ·
            {{ replay()?.badRows | number }} bad · {{ replay()?.loops }} loop(s) ·
            {{ replay()?.rps }}/s · {{ replay()?.uptimeSec }}s
          </div>
        </div>
        <div class="row" style="gap:8px">
          <button class="btn btn-sm" (click)="replayAction(replay()?.paused ? 'resume' : 'pause')">
            <app-icon [name]="replay()?.paused ? 'play' : 'square'" [size]="13" /> {{ replay()?.paused ? 'Resume' : 'Pause' }}
          </button>
          <select class="input" style="width:auto;padding:4px 8px;font-size:12px" [value]="replay()?.speed || 5" (change)="setSpeed($event)">
            <option value="1">1x</option><option value="5">5x</option><option value="20">20x</option>
          </select>
          <button class="btn btn-sm" (click)="replayAction('restart')"><app-icon name="refresh-cw" [size]="13" /> Restart</button>
          <button class="btn btn-sm" (click)="replayAction('stop')"><app-icon name="x" [size]="13" /> Stop</button>
        </div>
      </div>
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <span class="muted" style="font-size:11px;align-self:center">Columns:</span>
        @for (ci of tableCols(); track ci) {
          <button class="btn btn-sm" style="padding:2px 8px;font-size:11px" [class.btn-primary]="shownCols().includes(ci)" (click)="toggleCol(ci)">{{ replay()?.headers?.[ci] || ('col' + (ci+1)) }}</button>
        }
      </div>
      <div style="overflow:auto;margin-top:10px;max-height:300px">
        <table class="table" style="font-size:11px">
          <tr>@for (ci of shownCols(); track ci) { <th>{{ replay()?.headers?.[ci] || ('col' + (ci+1)) }}</th> }<th>Status</th></tr>
          @for (r of replay()?.latest || []; track r.i + '-' + $index) {
            <tr>
              @for (ci of shownCols(); track ci) { <td>{{ r.cells?.[ci] ?? '' }}</td> }
              <td>@if (r.problems?.length) { <span class="badge red">{{ r.problems[0] }}</span> } @else { <span class="badge green">ok</span> }</td>
            </tr>
          }
        </table>
      </div>
    </div>
  } @else if (!src.active() && src.loaded()) {
    <div class="card" style="text-align:center;padding:44px">
      <app-icon name="activity" [size]="40" />
      <div style="margin-top:10px;font-weight:600">Upload a file or start the Simulator to see live data</div>
      <div class="row" style="justify-content:center;margin-top:14px">
        <a class="btn btn-primary" routerLink="/csv-analyzer">Upload a CSV</a>
        <a class="btn" routerLink="/simulator">Start Simulator</a>
      </div>
    </div>
  }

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
  private replayTimer?: any;
  replay = signal<any>(null);
  shownCols = signal<number[]>([]);
  src = inject(SourceService);

  constructor(public live: LiveService, private api: ApiService) {
    // react to active-source changes: start replay for file sources, stop polling otherwise
    effect(() => {
      const a = this.src.active();
      this.src.activeId();
      if (!this.src.loaded()) return;
      const sid = this.src.activeId();
      if (a?.type === 'file' && sid) {
        this.api.post<any>(`/sources/${sid}/replay`, { action: 'start', speed: 5 }).subscribe(() => this.pollReplay(sid));
      } else {
        this.stopReplayPoll();
        this.replay.set(null);
      }
    });
  }

  summarize(e: any): string {
    const p = e.payload || {};
    if (e.topic === 'record') return `${p.id || ''} ${p.customer || ''} ${p.amount ?? ''}`.trim() || 'record';
    if (e.topic === 'metrics') return `${p.processed ?? ''} processed`;
    return JSON.stringify(p).slice(0, 80);
  }

  ngOnInit() {
    this.live.connect();
    this.src.load();
    this.timer = setInterval(() => this.updateChart(), 1000);
    setTimeout(() => this.buildChart(), 300);
  }

  private pollReplay(sid: number) {
    clearInterval(this.replayTimer);
    this.replayTimer = setInterval(() => {
      if (this.src.activeId() !== sid || this.src.active()?.type !== 'file') { this.stopReplayPoll(); return; }
      this.api.get<any>(`/sources/${sid}/replay`).subscribe(r => {
        this.replay.set(r);
        if (r?.active && !this.shownCols().length) {
          this.shownCols.set((r.headers || []).slice(0, 8).map((_: any, i: number) => i));
        }
        if (!r?.active) this.stopReplayPoll();
      });
    }, 1000);
  }
  private stopReplayPoll() { clearInterval(this.replayTimer); this.replayTimer = undefined; }
  tableCols(): number[] { return Array.from({ length: Math.min(this.replay()?.headers?.length || 0, 50) }, (_, i) => i); }
  toggleCol(ci: number) {
    this.shownCols.update(c => c.includes(ci) ? c.filter(x => x !== ci) : (c.length < 8 ? [...c, ci].sort() : c));
  }
  setSpeed(e: Event) { const sid = this.src.activeId(); if (sid) this.api.post(`/sources/${sid}/replay`, { action: 'speed', speed: +(e.target as HTMLSelectElement).value }).subscribe(); }
  replayAction(action: string) {
    const sid = this.src.activeId(); if (!sid) return;
    this.api.post<any>(`/sources/${sid}/replay`, { action }).subscribe(r => {
      this.replay.set(r);
      if (action === 'stop') this.stopReplayPoll();
      else if (action === 'start' || action === 'restart') this.pollReplay(sid);
    });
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

  ngOnDestroy() { clearInterval(this.timer); this.stopReplayPoll(); this.chart?.destroy(); }
}
