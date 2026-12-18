import { Component, OnInit, effect, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-history',
  standalone: true,
  imports: [DatePipe, IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">History</h1>
  <p class="page-sub">Timeline for your active source.</p>

  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {

  <div class="grid" style="grid-template-columns: 1fr 1fr; gap:16px" class="resp2">
    <div class="card">
      <strong>Incident history</strong>
      <div style="max-height:440px;overflow:auto;margin-top:10px;display:flex;flex-direction:column;gap:8px">
        @for (i of incidents; track i.id) {
          <div style="padding:10px;border:1px solid var(--border);border-radius:10px;font-size:12px">
            <div class="row" style="justify-content:space-between">
              <span class="badge" [class.yellow]="i.severity==='warning'" [class.red]="i.severity==='critical'" [class.green]="i.status==='resolved'">{{ i.status === 'resolved' ? 'resolved' : i.severity }}</span>
              <span class="muted" style="font-size:10px">{{ i.created_at | date:'MMM d, HH:mm' }}</span>
            </div>
            <div style="margin-top:6px;font-weight:600">{{ i.title }}</div>
            <div class="muted">{{ i.type }}</div>
          </div>
        } @empty { <div class="muted" style="padding:20px;text-align:center">No incidents yet</div> }
      </div>
    </div>
    <div class="card">
      <strong>Recovery &amp; audit history</strong>
      <div style="max-height:440px;overflow:auto;margin-top:10px;display:flex;flex-direction:column;gap:6px">
        @for (l of audit; track l.id) {
          <div class="row" style="justify-content:space-between;font-size:12px;padding:8px 10px;border:1px solid var(--border);border-radius:9px">
            <span class="badge gray" style="font-size:10px">{{ l.action }}</span>
            <span class="muted" style="flex:1;margin:0 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{ l.detail }}</span>
            <span class="badge" [class.green]="l.result==='ok'" [class.red]="l.result!=='ok'" style="font-size:10px">{{ l.result }}</span>
            <span class="muted" style="font-size:10px;margin-left:8px">{{ l.created_at | date:'HH:mm' }}</span>
          </div>
        } @empty { <div class="muted" style="padding:20px;text-align:center">No activity yet</div> }
      </div>
    </div>
  </div>
  }
  `,
  styles: [`@media (max-width: 900px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class HistoryComponent implements OnInit {
  incidents: any[] = []; audit: any[] = [];
  src = inject(SourceService);
  constructor(private api: ApiService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  ngOnInit() { this.src.load().then(() => this.load()); }
  load() {
    this.api.get<any[]>('/incidents' + this.src.q()).subscribe(i => (this.incidents = i));
    this.api.get<any[]>('/audit' + this.src.q()).subscribe(a => (this.audit = a.slice(0, 80)));
  }
}
