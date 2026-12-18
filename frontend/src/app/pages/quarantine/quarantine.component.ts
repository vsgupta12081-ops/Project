import { Component, OnDestroy, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-quarantine',
  standalone: true,
  imports: [DatePipe, IconComponent],
  template: `
  <h1 class="page-title">Quarantine</h1>
  <p class="page-sub">Bad records isolated by the recovery worker — review and release safe ones.</p>

  <div class="card">
    @if (!rows.length) {
      <div class="empty"><app-icon name="check-circle" /><div>Quarantine is empty</div></div>
    } @else {
      <table class="table">
        <tr><th>#</th><th>Reason</th><th>Raw record</th><th>Time</th><th></th></tr>
        @for (q of rows; track q.id) {
          <tr>
            <td class="muted">{{ q.id }}</td>
            <td><span class="badge yellow">{{ q.reason }}</span></td>
            <td style="max-width:380px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" [title]="q.raw"><code style="font-size:11px">{{ q.raw }}</code></td>
            <td class="muted" style="font-size:12px;white-space:nowrap">{{ q.created_at | date:'MMM d, HH:mm:ss' }}</td>
            <td><button class="btn btn-sm btn-success" (click)="release(q)"><app-icon name="check-circle" [size]="13" /> Release</button></td>
          </tr>
        }
      </table>
    }
  </div>
  `,
})
export class QuarantineComponent implements OnInit, OnDestroy {
  rows: any[] = [];
  private timer: any;
  constructor(private api: ApiService, private toast: ToastService) {}
  ngOnInit() { this.load(); this.timer = setInterval(() => this.load(), 8000); }
  load() { this.api.get<any[]>('/quarantine').subscribe(r => (this.rows = r)); }
  release(q: any) {
    this.api.post(`/quarantine/${q.id}/release`).subscribe(() => { this.toast.ok('Record released'); this.load(); });
  }
  ngOnDestroy() { clearInterval(this.timer); }
}
