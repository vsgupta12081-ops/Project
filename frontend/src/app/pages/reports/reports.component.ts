import { Component, effect, inject, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [DatePipe, IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">Reports</h1>
  <p class="page-sub">Export reports for the active source only.</p>

  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {

  <div class="grid g3">
    @for (r of reportTypes; track r.key) {
      <div class="card">
        <app-icon [name]="r.icon" [size]="26" />
        <h3 style="margin:12px 0 6px;font-size:15px">{{ r.title }}</h3>
        <p class="muted" style="font-size:12px;margin:0 0 14px">{{ r.desc }}</p>
        <div class="row">
          <button class="btn btn-sm" (click)="exportCsv(r.key)"><app-icon name="download" [size]="13" /> CSV</button>
          <button class="btn btn-sm" (click)="exportPdf(r.key)"><app-icon name="file-text" [size]="13" /> PDF</button>
        </div>
      </div>
    }
  </div>

  <div class="card" style="margin-top:16px">
    <strong>Recent audit activity</strong>
    <table class="table" style="margin-top:10px">
      <tr><th>Action</th><th>Detail</th><th>Result</th><th>Time</th></tr>
      @for (l of audit.slice(0, 15); track l.id) {
        <tr><td><span class="badge gray">{{ l.action }}</span></td><td class="muted" style="font-size:12px">{{ l.detail }}</td>
          <td><span class="badge" [class.green]="l.result==='ok'" [class.red]="l.result!=='ok'">{{ l.result }}</span></td>
          <td class="muted" style="font-size:12px">{{ l.created_at | date:'MMM d, HH:mm' }}</td></tr>
      } @empty { <tr><td colspan="4" class="muted">No activity</td></tr> }
    </table>
  </div>
  }
  `,
})
export class ReportsComponent implements OnInit {
  audit: any[] = [];
  reportTypes = [
    { key: 'incidents', title: 'Incidents Report', desc: 'All detected incidents with severity, status and AI explanations.', icon: 'alert-triangle' },
    { key: 'quarantine', title: 'Quarantine Report', desc: 'Isolated bad records with reasons and timestamps.', icon: 'package-x' },
    { key: 'audit', title: 'Recovery Audit', desc: 'Every auto-recovery and repair action with results.', icon: 'history' },
  ];
  src = inject(SourceService);
  constructor(private api: ApiService, private toast: ToastService) { this.src.load().then(() => this.ngOnInit()); }
  ngOnInit() { this.api.get<any[]>('/audit').subscribe(a => (this.audit = a)); }

  private fetch(key: string): Promise<any[]> {
    return new Promise(res => this.api.get<any[]>(`/${key}`).subscribe(a => res(a)));
  }
  async exportCsv(key: string) {
    const rows = await this.fetch(key);
    if (!rows.length) { this.toast.info('Nothing to export'); return; }
    const headers = Object.keys(rows[0]);
    const esc = (v: any) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = [headers.join(','), ...rows.map(r => headers.map(h => esc(r[h])).join(','))].join('\n');
    this.download(csv, `${key}_report.csv`, 'text/csv');
    this.toast.ok(`${key} report exported`);
  }
  async exportPdf(key: string) {
    const rows = await this.fetch(key);
    if (!rows.length) { this.toast.info('Nothing to export'); return; }
    const headers = Object.keys(rows[0]);
    const html = `<html><head><title>${key} report</title><style>body{font-family:sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;font-size:11px;text-align:left}</style></head><body>
      <h2>DataRescue — ${key} report</h2><p>Generated ${new Date().toLocaleString()}</p>
      <table><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>
      ${rows.slice(0, 500).map(r => `<tr>${headers.map(h => `<td>${String(r[h] ?? '').slice(0, 120)}</td>`).join('')}</tr>`).join('')}
      </table></body></html>`;
    const w = window.open('', '_blank');
    if (w) { w.document.write(html); w.document.close(); w.print(); }
    this.toast.info('PDF: use the print dialog → Save as PDF');
  }
  private download(content: string, name: string, type: string) {
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.click(); URL.revokeObjectURL(a.href);
  }
}
