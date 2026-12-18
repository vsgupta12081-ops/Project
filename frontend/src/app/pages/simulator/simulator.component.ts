import { Component, OnDestroy, OnInit, signal, inject } from '@angular/core';
import { DecimalPipe, DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
import { LiveService } from '../../core/live.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

interface Fault { type: string; label: string; desc: string; icon: string; danger?: boolean }

@Component({
  selector: 'app-simulator',
  standalone: true,
  imports: [DecimalPipe, DatePipe, IconComponent],
  template: `
  <h1 class="page-title">Data Simulator</h1>
  <p class="page-sub">Continuously emits fake e-commerce/bank events. Inject faults to test detection &amp; auto recovery.</p>

  <div class="grid" style="grid-template-columns: 1fr 1.4fr; gap:16px" class="resp2">
    <div>
      <div class="card" style="margin-bottom:16px">
        <div class="row" style="justify-content:space-between">
          <div>
            <strong>Pipeline: ecommerce-orders</strong>
            <div class="muted" style="font-size:12px">Live simulator · events every ~1.5s</div>
          </div>
          <span class="badge" [class.green]="pipeStatus() === 'running'" [class.gray]="pipeStatus() === 'stopped'" [class.yellow]="pipeStatus() === 'degraded'">
            <span class="live-dot"></span> {{ pipeStatus() }}
          </span>
        </div>
        <div class="grid g3" style="margin-top:14px">
          <div class="muted" style="font-size:12px">Processed<strong style="display:block;font-size:18px;color:var(--text)">{{ live.metrics().processed | number }}</strong></div>
          <div class="muted" style="font-size:12px">Quarantined<strong style="display:block;font-size:18px;color:var(--yellow)">{{ live.metrics().quarantined | number }}</strong></div>
          <div class="muted" style="font-size:12px">Latency<strong style="display:block;font-size:18px;color:var(--text)">{{ live.metrics().latencyMs }} ms</strong></div>
        </div>
        <div class="row" style="margin-top:14px;gap:10px">
          <button class="btn btn-success btn-sm" (click)="startPipe()" [disabled]="pipeStatus() === 'running'"><app-icon name="play" [size]="13" /> Start</button>
          <button class="btn btn-danger btn-sm" (click)="stopPipe()" [disabled]="pipeStatus() === 'stopped'"><app-icon name="square" [size]="13" /> Stop pipeline</button>
          <button class="btn btn-sm" (click)="clearFaults()"><app-icon name="refresh-cw" [size]="13" /> Clear faults</button>
        </div>
      </div>

      <div class="card">
        <strong>Inject faults</strong>
        <p class="muted" style="font-size:12px;margin:4px 0 12px">Each fault triggers real detection → AI explanation → auto recovery.</p>
        <div style="display:flex;flex-direction:column;gap:10px">
          @for (f of faults; track f.type) {
            <button class="btn" style="justify-content:flex-start;text-align:left;height:auto;padding:12px 14px" (click)="inject(f.type)">
              <app-icon [name]="f.icon" [size]="17" />
              <span><strong style="display:block;font-size:13px">{{ f.label }}</strong>
              <span class="muted" style="font-size:11px;font-weight:400">{{ f.desc }}</span></span>
            </button>
          }
        </div>
      </div>
    </div>

    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:10px">
        <strong>Activity feed</strong>
        <span class="badge" [class.green]="live.connected()" [class.red]="!live.connected()">{{ live.connected() ? 'live' : 'offline' }}</span>
      </div>
      <div style="max-height:520px;overflow:auto;display:flex;flex-direction:column;gap:8px">
        @for (e of live.events().slice(0, 60); track e.ts + '-' + $index) {
          <div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;font-size:12px">
            <div class="row" style="justify-content:space-between">
              <span class="badge" [class.blue]="e.topic==='record'" [class.yellow]="e.topic==='incident'" [class.red]="e.topic==='fault'" [class.green]="e.topic==='approval'" [class.gray]="!['record','incident','fault','approval'].includes(e.topic)">{{ e.topic }}</span>
              <span class="muted" style="font-size:10px">{{ e.ts | date:'HH:mm:ss' }}</span>
            </div>
            <div class="muted" style="margin-top:6px;word-break:break-word">{{ preview(e) }}</div>
          </div>
        } @empty {
          <div class="empty"><app-icon name="activity" /><div>Events will appear here…</div></div>
        }
      </div>
    </div>
  </div>
  `,
  styles: [`@media (max-width: 1000px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class SimulatorComponent implements OnInit, OnDestroy {
  live = this.liveService;
  pipeStatus = signal('running');
  faults: Fault[] = [
    { type: 'bad_data', label: 'Inject bad data', desc: 'Malformed amounts & missing fields → quarantine + repair', icon: 'alert-triangle' },
    { type: 'duplicates', label: 'Inject duplicates', desc: 'Repeated record IDs → dedupe recovery', icon: 'database' },
    { type: 'schema', label: 'Change schema', desc: 'New unexpected field → approval queue (risky)', icon: 'settings' },
    { type: 'delay', label: 'Add delay', desc: 'Pipeline slows down → lag detection', icon: 'clock' },
  ];

  src = inject(SourceService);
  constructor(private api: ApiService, private liveService: LiveService, private toast: ToastService) {}

  ngOnInit() {
    this.liveService.connect();
    this.refreshStatus();
  }
  private refreshStatus() {
    this.api.get<any[]>('/pipelines').subscribe(ps => {
      const p = ps.find(x => x.name === 'ecommerce-orders') || ps[0];
      if (p) this.pipeStatus.set(p.status);
    });
  }
  inject(type: string) {
    this.api.post(`/simulator/fault`, { type }).subscribe({
      next: () => this.toast.info(`Fault injected: ${type} — watch detection & recovery`),
      error: () => this.toast.err('Injection failed'),
    });
  }
  clearFaults() {
    this.api.post('/simulator/clear').subscribe(() => this.toast.ok('Faults cleared, incidents resolved'));
  }
  stopPipe() {
    this.api.post('/simulator/stop-pipeline').subscribe(() => { this.pipeStatus.set('stopped'); this.toast.info('Pipeline stopped — watching for auto-recovery restart'); setTimeout(() => this.refreshStatus(), 3000); });
  }
  startPipe() {
    this.api.post('/simulator/start-pipeline').subscribe((srcRow:any) => { this.pipeStatus.set('running'); if (srcRow?.id) this.src.select(srcRow.id); this.toast.ok('Simulated stream started — now the active source'); this.refreshStatus(); });
  }
  preview(e: any): string {
    const p = e.payload || {};
    if (e.topic === 'record') return `${p.id || ''} · ${p.customer || ''} · ${p.amount ?? ''}${(p.problems || []).length ? ' ⚠ ' + p.problems.join(',') : ''}`;
    return JSON.stringify(p).slice(0, 140);
  }
  ngOnDestroy() { /* keep WS alive for other pages via service */ }
}
