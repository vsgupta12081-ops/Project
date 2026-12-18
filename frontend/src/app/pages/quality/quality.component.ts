import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { LiveService } from '../../core/live.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-quality',
  standalone: true,
  imports: [IconComponent],
  template: `
  <h1 class="page-title">Data Quality</h1>
  <p class="page-sub">Continuous quality checks across all pipelines.</p>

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
  </div>
  `,
})
export class QualityComponent implements OnInit {
  q: any = null;
  constructor(private api: ApiService) {}
  scoreColor() { const s = this.q?.score ?? 0; return s >= 80 ? 'var(--green)' : s >= 50 ? 'var(--yellow)' : 'var(--red)'; }
  ngOnInit() { this.api.get<any>('/quality').subscribe(q => (this.q = q)); }
}
