import { Component, OnDestroy, OnInit, effect, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { LiveService } from '../../core/live.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-recovery',
  standalone: true,
  imports: [DatePipe, IconComponent, EmptyStateComponent],
  template: `
  <h1 class="page-title">Auto Recovery</h1>
  <p class="page-sub">Recovery actions &amp; approval queue for your active source.</p>

  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {

  <div class="grid" style="grid-template-columns: 1.2fr 1fr; gap:16px" class="resp2">
    <div class="card">
      <strong>Approval queue</strong>
      <p class="muted" style="font-size:12px;margin:4px 0 12px">Risky actions (schema changes, deletions) require your approval.</p>
      @if (!approvals.length) {
        <div class="empty" style="padding:30px"><app-icon name="check-circle" /><div>Queue empty — nothing needs approval</div></div>
      } @else {
        <div style="display:flex;flex-direction:column;gap:10px">
          @for (a of approvals; track a.id) {
            <div style="padding:12px;border:1px solid var(--border);border-radius:10px">
              <div class="row" style="justify-content:space-between">
                <strong style="font-size:13px">{{ a.description }}</strong>
                <span class="badge" [class.yellow]="a.status==='pending'" [class.green]="a.status==='approved'" [class.red]="a.status==='rejected'">{{ a.status }}</span>
              </div>
              <div class="muted" style="font-size:11px;margin-top:4px">{{ a.action }} · {{ a.created_at | date:'MMM d, HH:mm' }}</div>
              @if (a.status === 'pending') {
                <div class="row" style="margin-top:10px;gap:8px">
                  <button class="btn btn-sm btn-success" (click)="decide(a, true)"><app-icon name="check-circle" [size]="13" /> Approve</button>
                  <button class="btn btn-sm btn-danger" (click)="decide(a, false)"><app-icon name="x" [size]="13" /> Reject</button>
                </div>
              }
            </div>
          }
        </div>
      }
    </div>

    <div class="card">
      <strong>Recovery audit log</strong>
      <div style="max-height:480px;overflow:auto;margin-top:10px;display:flex;flex-direction:column;gap:6px">
        @for (l of audit; track l.id) {
          <div class="row" style="justify-content:space-between;font-size:12px;padding:8px 10px;border:1px solid var(--border);border-radius:9px">
            <div>
              <span class="badge gray" style="font-size:10px">{{ l.action }}</span>
              <span class="muted" style="margin-left:8px">{{ l.detail }}</span>
            </div>
            <div class="row" style="gap:8px;flex-shrink:0">
              <span class="badge" [class.green]="l.result==='ok'" [class.red]="l.result!=='ok'" style="font-size:10px">{{ l.result }}</span>
              <span class="muted" style="font-size:10px">{{ l.created_at | date:'HH:mm:ss' }}</span>
            </div>
          </div>
        } @empty { <div class="muted" style="padding:20px;text-align:center">No actions yet</div> }
      </div>
    </div>
  </div>
  }
  `,
  styles: [`@media (max-width: 1000px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class RecoveryComponent implements OnInit, OnDestroy {
  approvals: any[] = [];
  audit: any[] = [];
  private timer: any;
  src = inject(SourceService);
  constructor(private api: ApiService, private live: LiveService, private toast: ToastService) {
    effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); });
  }
  ngOnInit() {
    this.live.connect();
    this.load();
    this.timer = setInterval(() => this.load(), 8000);
  }
  load() {
    this.api.get<any[]>('/approvals' + this.src.q()).subscribe(a => (this.approvals = a));
    this.api.get<any[]>('/audit' + this.src.q()).subscribe(a => (this.audit = a.slice(0, 60)));
  }
  decide(a: any, approve: boolean) {
    this.api.post(`/approvals/${a.id}/decide`, { approve }).subscribe(() => {
      this.toast.ok(approve ? 'Action approved' : 'Action rejected');
      this.load();
    });
  }
  ngOnDestroy() { clearInterval(this.timer); }
}
