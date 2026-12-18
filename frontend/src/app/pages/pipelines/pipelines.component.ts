import { Component, OnInit, signal, effect, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';
import { SourceService } from '../../core/source.service';
import { EmptyStateComponent } from '../../core/empty-state';

@Component({
  selector: 'app-pipelines',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, DatePipe, DecimalPipe, EmptyStateComponent],
  template: `
  <div class="row" style="justify-content:space-between">
    <div><h1 class="page-title">Pipelines</h1><p class="page-sub">Pipelines for the active data source.</p></div>
    <button class="btn btn-primary" (click="showForm.set(!showForm())"><app-icon name="plus" [size]="15" /> New pipeline</button>
  </div>

  @if (showForm()) {
    <div class="card" style="margin-bottom:16px">
      <div class="grid g3">
        <div><label class="f">Name</label><input class="input" [(ngModel)]="form.name" placeholder="e.g. payments-feed" /></div>
        <div><label class="f">Source</label>
          <select class="input" [(ngModel)]="form.source"><option>simulator</option><option>kafka</option><option>api-ingest</option><option>manual</option></select></div>
        <div style="align-self:end"><button class="btn btn-primary" style="width:100%;justify-content:center" (click)="create()">Create</button></div>
      </div>
    </div>
  }

  <div class="grid g3">
    @for (p of pipes; track p.id) {
      <div class="card">
        <div class="row" style="justify-content:space-between">
          <strong>{{ p.name }}</strong>
          <span class="badge" [class.green]="p.status==='running'" [class.gray]="p.status==='stopped'" [class.yellow]="p.status==='degraded'">
            <span class="live-dot" [style.background]="p.status==='running' ? 'var(--green)' : 'var(--text-dim)'"></span> {{ p.status }}
          </span>
        </div>
        <div class="muted" style="font-size:12px;margin:8px 0">source: {{ p.source }} · created {{ p.created_at | date:'MMM d' }}</div>
        <div class="grid g2" style="font-size:12px;margin-bottom:12px">
          <div class="muted">Processed<strong style="display:block;font-size:16px;color:var(--text)">{{ p.records_processed | number }}</strong></div>
          <div class="muted">Quarantined<strong style="display:block;font-size:16px;color:var(--yellow)">{{ p.records_quarantined | number }}</strong></div>
        </div>
        @if (p.last_error) { <div class="badge red" style="margin-bottom:10px">{{ p.last_error }}</div> }
        <div class="row" style="gap:8px">
          @if (p.status !== 'running') { <button class="btn btn-sm btn-success" (click)="setStatus(p,'start')"><app-icon name="play" [size]="13" /> Start</button> }
          @if (p.status !== 'stopped') { <button class="btn btn-sm btn-danger" (click)="setStatus(p,'stop')"><app-icon name="square" [size]="13" /> Stop</button> }
        </div>
      </div>
    } @empty { <div class="card empty" style="grid-column:1/-1"><app-icon name="git-branch" /><div>No pipelines yet</div></div> }
  </div>
  `,
})
export class PipelinesComponent implements OnInit {
  pipes: any[] = [];
  showForm = signal(false);
  form = { name: '', source: 'simulator' };
  src = inject(SourceService);
  constructor(private api: ApiService, private toast: ToastService) { effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); }); }
  ngOnInit() { this.load(); }
  load() { this.api.get<any[]>('/pipelines' + this.src.q()).subscribe(p => (this.pipes = p)); }
  create() {
    if (!this.form.name.trim()) { this.toast.err('Name required'); return; }
    this.api.post<any>('/pipelines', this.form).subscribe(p => {
      this.pipes.unshift(p); this.showForm.set(false); this.form.name = ''; this.toast.ok('Pipeline created');
    });
  }
  setStatus(p: any, action: 'start' | 'stop') {
    this.api.post(`/pipelines/${p.id}/${action}`).subscribe(() => { this.load(); this.toast.ok(`Pipeline ${action}ed`); });
  }
}
