import { Component, OnInit } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-system',
  standalone: true,
  imports: [IconComponent, DecimalPipe],
  template: `
  <h1 class="page-title">System</h1>
  <p class="page-sub">How data flows through DataRescue — and live status of each part.</p>

  <div class="card" style="max-width:820px;margin-bottom:16px">
    <div class="row" style="justify-content:space-between;margin-bottom:14px">
      <strong>Where is everything?</strong>
      <span class="badge" [class.blue]="mode !== 'full'" [class.green]="mode === 'full'">{{ mode === 'full' ? 'Real Kafka + Spark (Docker)' : 'Standard mode' }}</span>
    </div>
    <div style="display:flex;flex-wrap:wrap;align-items:stretch;gap:8px;font-size:12px">
      @for (n of nodes; track n.name; let last = $last) {
        <div class="row" style="gap:8px;align-items:center">
          <div style="padding:10px 14px;border:1px solid var(--border);border-radius:10px;background:var(--bg-soft);min-width:120px">
            <app-icon [name]="n.icon" [size]="18" />
            <div style="font-weight:600;margin-top:4px">{{ n.name }}</div>
            <div class="muted" style="font-size:10.5px">{{ n.desc }}</div>
          </div>
          @if (!last) { <span class="muted">→</span> }
        </div>
      }
    </div>
    <div class="row" style="gap:10px;margin-top:16px">
      <a class="btn btn-sm btn-primary" href="/docs" target="_blank" rel="noopener"><app-icon name="file-text" [size]="14" /> Open API docs</a>
      <button class="btn btn-sm" (click)="refresh()"><app-icon name="refresh-cw" [size]="14" /> View health</button>
    </div>
  </div>

  <div class="grid g2" style="max-width:820px">
    <div class="card">
      <strong>System status</strong>
      <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;font-size:13px">
        <div class="row" style="justify-content:space-between"><span class="muted">Backend</span>
          <span class="badge" [class.green]="st?.backend?.ok" [class.red]="!st?.backend?.ok">{{ st?.backend?.ok ? 'ok' : 'down' }} · up {{ st?.backend?.uptimeSec ?? 0 }}s</span></div>
        <div class="row" style="justify-content:space-between"><span class="muted">Database</span>
          <span class="badge" [class.green]="st?.database?.ok" [class.red]="!st?.database?.ok">{{ st?.database?.ok ? 'ok' : 'error' }}</span></div>
        <div class="row" style="justify-content:space-between"><span class="muted">AI (Gemini)</span>
          <span class="badge" [class.green]="st?.ai?.working" [class.yellow]="st?.ai?.configured && !st?.ai?.working" [class.gray]="!st?.ai?.configured">
            {{ st?.ai?.working ? 'working' : st?.ai?.configured ? 'error' : 'not configured' }}{{ st?.ai?.model ? ' · ' + st.ai.model : '' }}</span></div>
        @if (st?.ai?.lastError) { <div class="muted" style="font-size:11px">last error: {{ st.ai.lastError.status }} {{ st.ai.lastError.message }}</div> }
        <div class="row" style="justify-content:space-between"><span class="muted">Kafka</span>
          @if (mode === 'full') {
            <span class="badge" [class.green]="st?.kafka?.reachable" [class.red]="!st?.kafka?.reachable">{{ st?.kafka?.reachable ? 'reachable · topic ' + st.kafka.topic : 'unreachable' }}</span>
          } @else { <span class="badge gray">Real Kafka + Spark runs in the Docker version</span> }
        </div>
        <div class="row" style="justify-content:space-between"><span class="muted">Spark</span>
          @if (mode === 'full') {
            <span class="badge" [class.green]="st?.spark?.batchesLastMin > 0" [class.yellow]="st?.spark?.enabled && !st?.spark?.lastBatchAt">{{ st?.spark?.lastBatchAt ? 'last batch ' + st.spark.lastBatchAt : 'no batches yet' }}</span>
          } @else { <span class="badge gray">Real Kafka + Spark runs in the Docker version</span> }
        </div>
      </div>
    </div>

    <div class="card">
      <strong>Architecture</strong>
      <p class="muted" style="font-size:12.5px;margin:10px 0;line-height:1.6">
        @if (mode === 'full') {
          This instance runs the real pipeline: events flow through Apache Kafka into a PySpark Structured Streaming job that runs the same quality checks and posts findings to this backend.
        } @else {
          This public site runs in standard mode: uploads are analyzed directly and the built-in simulator can generate a live stream. The same checks, quarantine, incidents and auto-recovery apply.
        }
      </p>
      <div class="muted" style="font-size:12px">Want the real Kafka + Spark version? See the <a href="https://github.com/vsgupta12081-ops/Project" target="_blank" rel="noopener">README</a> for copy-paste Docker commands.</div>
    </div>
  </div>
  `,
})
export class SystemComponent implements OnInit {
  mode = ''; st: any = null;
  nodes = [
    { name: 'Frontend', desc: 'Angular app (this UI)', icon: 'layout-dashboard' },
    { name: 'Backend', desc: 'Express API + checks', icon: 'server' },
    { name: 'Database', desc: 'SQLite store', icon: 'database' },
    { name: 'Kafka', desc: 'event queue (Docker)', icon: 'inbox' },
    { name: 'Spark', desc: 'streaming checks (Docker)', icon: 'zap' },
  ];
  constructor(private api: ApiService) {}
  ngOnInit() { this.refresh(); }
  refresh() {
    this.api.get<any>('/health').subscribe(h => (this.mode = h.mode || 'demo'));
    this.api.get<any>('/system/status').subscribe(s => (this.st = s), () => {});
  }
}
