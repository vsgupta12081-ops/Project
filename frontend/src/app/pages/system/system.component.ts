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
  <p class="page-sub">How data flows through DataRescue.</p>

  <div class="card" style="max-width:760px">
    <div class="row" style="justify-content:space-between;margin-bottom:20px">
      <strong>Architecture</strong>
      <span class="badge" [class.blue]="mode !== 'full'" [class.green]="mode === 'full'">{{ mode === 'full' ? 'Real Kafka + Spark (Docker)' : 'Standard mode' }}</span>
    </div>

    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12.5px">
      @for (step of steps; track step.name; let last = $last) {
        <div class="row" style="gap:8px;align-items:center">
          <div style="padding:10px 14px;border:1px solid var(--border);border-radius:10px;background:var(--bg-soft);text-align:center;min-width:110px">
            <app-icon [name]="step.icon" [size]="18" />
            <div style="font-weight:600;margin-top:4px">{{ step.name }}</div>
            <div class="muted" style="font-size:10.5px">{{ step.desc }}</div>
          </div>
          @if (!last) { <span class="muted">→</span> }
        </div>
      }
    </div>

    <div style="margin-top:20px;padding:14px;border:1px solid var(--border);border-radius:10px;font-size:13px;line-height:1.6">
      @if (mode === 'full') {
        <p style="margin:0">This instance runs the <strong>real pipeline</strong>: events flow through Apache Kafka into a PySpark Structured Streaming job that runs quality checks and posts findings here.</p>
      } @else {
        <p style="margin:0 0 8px">This public site runs in <strong>standard mode</strong>: uploads are analyzed directly and the built-in simulator can generate a live stream. The same checks, quarantine, incidents and auto-recovery apply.</p>
        <p style="margin:0" class="muted">Want the real Kafka + Spark version? It runs locally via Docker — see the <a href="https://github.com/vsgupta12081-ops/Project" target="_blank" rel="noopener">README</a> for copy-paste commands.</p>
      }
    </div>

    <div class="grid g3" style="margin-top:16px;font-size:12px">
      <div class="muted">Health: <strong [style.color]="health?.status === 'ok' ? 'var(--green)' : 'var(--red)'">{{ health?.status || '…' }}</strong></div>
      <div class="muted">Mode: <strong>{{ mode || '…' }}</strong></div>
      <div class="muted">Uptime: <strong>{{ health?.uptime ? (health.uptime | number) + 's' : '—' }}</strong></div>
    </div>
  </div>
  `,
})
export class SystemComponent implements OnInit {
  mode = ''; health: any = null;
  steps = [
    { name: 'Data source', desc: 'CSV upload or live stream', icon: 'database' },
    { name: 'Kafka', desc: 'durable event queue', icon: 'server' },
    { name: 'Spark', desc: 'streaming quality checks', icon: 'zap' },
    { name: 'Detection + AI', desc: 'findings & explanations', icon: 'brain' },
    { name: 'Auto Recovery', desc: 'repairs & approvals', icon: 'shield-check' },
    { name: 'Dashboard', desc: 'this UI', icon: 'layout-dashboard' },
  ];
  constructor(private api: ApiService) {}
  ngOnInit() {
    this.api.get<any>('/health').subscribe(h => { this.health = h; this.mode = h.mode || 'demo'; });
  }
}
