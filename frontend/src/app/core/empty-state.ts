import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SourceService } from './source.service';
import { ToastService } from './toast.service';
import { IconComponent } from './icons';

/** Shown on every data page when no active source is selected. */
@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
  <div class="card" style="text-align:center;padding:44px 24px;max-width:640px;margin:30px auto">
    <app-icon name="inbox" [size]="40" />
    <h2 style="margin:14px 0 6px">No active data source</h2>
    <p class="muted" style="margin:0 0 20px">Upload a file, stream events to <code>/api/ingest</code>, or start the simulator — everything on this page will follow that source.</p>
    <div class="row" style="justify-content:center;gap:10px">
      <a class="btn btn-primary" routerLink="/csv-analyzer"><app-icon name="upload" [size]="15" /> Upload a CSV</a>
      <button class="btn" [disabled]="loading" (click)="loadSample()"><app-icon name="file-spreadsheet" [size]="15" /> {{ loading ? 'Loading…' : 'Load a sample file' }}</button>
    </div>
  </div>`,
})
export class EmptyStateComponent {
  loading = false;
  private src = inject(SourceService);
  private toast = inject(ToastService);
  async loadSample() {
    this.loading = true;
    try {
      const res = await this.src.loadSample('sales');
      this.toast.ok(res?.source ? `Sample source "${res.source.name}" loaded` : 'Could not load sample');
    } catch { this.toast.err('Could not load sample'); }
    this.loading = false;
  }
}
