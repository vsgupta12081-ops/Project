import { Component, OnDestroy, OnInit, effect, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-quarantine',
  standalone: true,
  imports: [DatePipe, IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">Quarantine</h1>
  <p class="page-sub">Bad records isolated from your active source — restore good ones or delete.</p>

  @if (!src.active() && src.loaded()) {
    <app-empty-state />
  } @else {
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
            <td style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" [title]="q.raw"><code style="font-size:11px">{{ q.raw }}</code></td>
            <td class="muted" style="font-size:12px;white-space:nowrap">{{ q.created_at | date:'MMM d, HH:mm:ss' }}</td>
            <td class="row" style="gap:6px">
              <button class="btn btn-sm" (click)="restore(q)"><app-icon name="refresh-cw" [size]="13" /> Restore</button>
              <button class="btn btn-sm btn-danger" (click)="del(q)"><app-icon name="x" [size]="13" /> Delete</button>
            </td>
          </tr>
        }
      </table>
    }
  </div>
  }
  `,
})
export class QuarantineComponent implements OnInit, OnDestroy {
  rows: any[] = [];
  private timer: any;
  src = inject(SourceService);
  constructor(private api: ApiService, private toast: ToastService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  ngOnInit() { this.src.load().then(() => this.load()); this.timer = setInterval(() => this.load(), 8000); }
  load() { this.api.get<any[]>('/quarantine' + this.src.q()).subscribe(r => (this.rows = r)); }
  restore(q: any) {
    this.api.post(`/quarantine/${q.id}/restore`).subscribe(() => { this.toast.ok('Record restored to source'); this.load(); });
  }
  del(q: any) {
    this.api.post(`/quarantine/${q.id}/release`).subscribe(() => { this.toast.ok('Record deleted'); this.load(); });
  }
  ngOnDestroy() { clearInterval(this.timer); }
}
