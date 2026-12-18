import { Component, OnInit, effect, inject } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
import { LiveService } from '../../core/live.service';
import { IconComponent } from '../../core/icons';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-quality',
  standalone: true,
  imports: [IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">Data Quality</h1>
  <p class="page-sub">Quality findings for your active source.</p>

  @if (!src.active() && src.loaded()) {
    <app-empty-state />
  } @else {
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card" style="text-align:center">
      <div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em">Quality score</div>
      <div [style.color]="scoreColor()" style="font-size:44px;font-weight:800">{{ q?.score ?? '–' }}</div>
      <div style="height:8px;border-radius:99px;background:var(--bg-soft);overflow:hidden;margin-top:8px">
        <div [style.width.%]="q?.score ?? 0" [style.background]="scoreColor()" style="height:100%"></div>
      </div>
    </div>
    <div class="card kpi yellow"><div class="label">Open incidents</div><div class="value">{{ q?.openIncidents ?? '–' }}</div><div class="ic"><app-icon name="alert-triangle" /></div></div>
    <div class="card kpi blue"><div class="label">Quarantined records</div><div class="value">{{ q?.quarantined ?? '–' }}</div><div class="ic"><app-icon name="package-x" /></div></div>
    <div class="card kpi green"><div class="label">Safe repairs applied</div><div class="value">{{ q?.repairsApplied ?? '–' }}</div><div class="ic"><app-icon name="wrench" /></div></div>
  </div>

  @if (q?.meta?.recovery) {
    <div class="card" style="margin-bottom:16px">
      <strong>Auto recovery</strong>
      <p class="muted" style="font-size:13px;margin:8px 0 0">
        Before: <strong>{{ q.meta.recovery.before }}/100</strong> → After safe fixes: <strong [style.color]="recColor()">{{ q.meta.recovery.after }}/100</strong>
        · {{ q.meta.recovery.rowsRemoved }} row(s) cleaned · {{ q.meta.recovery.note }}
      </p>
      @if (q.meta.invalidRows) { <p class="muted" style="font-size:12px;margin:6px 0 0">{{ q.meta.invalidRows }} row(s) with invalid values need approval — see Auto Recovery.</p> }
    </div>
  }

  <div class="card">
    <strong>Quality checks</strong>
    <table class="table" style="margin-top:12px">
      <tr><th>Check</th><th>Incidents</th><th>Status</th></tr>
      @for (c of q?.checks ?? []; track c.name) {
        <tr>
          <td>{{ c.name }}</td>
          <td>{{ c.incidents }}</td>
          <td><span class="badge" [class.green]="c.status==='pass'" [class.yellow]="c.status==='warn'" [class.red]="c.status==='fail'">{{ c.status }}</span></td>
        </tr>
      } @empty { <tr><td colspan="3" class="muted">Loading…</td></tr> }
    </table>
    @if (q?.columns?.length) {
      <strong style="display:block;margin-top:16px">Column statistics</strong>
      <table class="table" style="margin-top:8px;font-size:12px">
        <tr><th>Column</th><th>Type</th><th>Missing</th><th>Unique</th></tr>
        @for (c of q.columns; track c.name) {
          <tr><td>{{ c.name }}</td><td><span class="badge gray">{{ c.type }}</span></td><td>{{ c.missing }}/{{ c.total }}</td><td>{{ c.unique }}</td></tr>
        }
      </table>
    }
  </div>
  }
  `,
})
export class QualityComponent implements OnInit {
  q: any = null;
  src = inject(SourceService);
  constructor(private api: ApiService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  scoreColor() { const s = this.q?.score ?? 0; return s >= 80 ? 'var(--green)' : s >= 50 ? 'var(--yellow)' : 'var(--red)'; }
  recColor() { const r = this.q?.meta?.recovery; return r && r.after >= r.before ? 'var(--green)' : 'var(--yellow)'; }
  load() { this.api.get<any>('/quality' + this.src.q()).subscribe(q => (this.q = q)); }
  ngOnInit() { this.src.load().then(() => this.load()); }
}
