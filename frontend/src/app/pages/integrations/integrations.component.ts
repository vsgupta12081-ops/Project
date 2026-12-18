import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-integrations',
  standalone: true,
  imports: [FormsModule, DatePipe, IconComponent],
  template: `
  <h1 class="page-title">Integrations</h1>
  <p class="page-sub">Send events from any system via the open <code>/api/ingest</code> endpoint. Docs: <a href="/docs" target="_blank">/docs</a></p>

  <div class="grid" style="grid-template-columns: 1fr 1.3fr; gap:16px" class="resp2">
    <div class="card">
      <strong>API keys</strong>
      <div class="row" style="margin:12px 0;gap:8px">
        <input class="input" style="flex:1" [(ngModel)]="newKeyLabel" placeholder="Key label (e.g. prod-etl)" />
        <button class="btn btn-primary btn-sm" (click)="createKey()"><app-icon name="plus" [size]="13" /> Create</button>
      </div>
      @for (k of keys; track k.id) {
        <div class="row" style="justify-content:space-between;padding:10px;border:1px solid var(--border);border-radius:9px;margin-bottom:8px">
          <div>
            <div style="font-size:13px;font-weight:600">{{ k.label }}</div>
            <code style="font-size:11px;color:var(--primary)">{{ k.key }}</code>
          </div>
          <div class="row" style="gap:6px">
            <button class="btn btn-sm" (click)="copy(k.key)"><app-icon name="copy" [size]="12" /> Copy</button>
            <button class="btn btn-sm btn-danger" (click)="del(k)"><app-icon name="x" [size]="12" /></button>
          </div>
        </div>
      } @empty { <div class="muted" style="font-size:13px">No keys yet — create one to start ingesting.</div> }
    </div>

    <div class="card">
      <strong>Send events</strong>
      <p class="muted" style="font-size:12px;margin:4px 0 12px">POST JSON events to <code>/api/ingest</code> with header <code>X-API-Key</code>.</p>
      <label class="f">cURL</label>
      <pre class="code">{{ curlExample }}</pre>
      <label class="f">Python</label>
      <pre class="code">{{ pyExample }}</pre>
      <label class="f">JavaScript</label>
      <pre class="code">{{ jsExample }}</pre>
    </div>
  </div>
  `,
  styles: [`@media (max-width: 1000px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class IntegrationsComponent implements OnInit {
  keys: any[] = [];
  newKeyLabel = '';
  origin = '';
  curlExample = ''; pyExample = ''; jsExample = '';
  constructor(private api: ApiService, private toast: ToastService) {}
  ngOnInit() {
    this.origin = location.origin;
    const o = this.origin;
    this.curlExample = `curl -X POST ${o}/api/ingest \\
  -H "X-API-Key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"pipeline":"orders","events":[{"id":"e1","amount":42.5}]}'`;
    this.pyExample = `import requests
requests.post("${o}/api/ingest",
  headers={"X-API-Key": "YOUR_KEY"},
  json={"pipeline": "orders",
        "events": [{"id": "e1", "amount": 42.5}]})`;
    this.jsExample = `fetch("${o}/api/ingest", {
  method: "POST",
  headers: { "X-API-Key": "YOUR_KEY",
             "Content-Type": "application/json" },
  body: JSON.stringify({ pipeline: "orders",
    events: [{ id: "e1", amount: 42.5 }] })
}).then(r => r.json()).then(console.log)`;
    this.api.get<any[]>('/integrations/keys').subscribe(k => (this.keys = k));
  }
  createKey() {
    this.api.post<any>('/integrations/keys', { label: this.newKeyLabel || 'default' }).subscribe(k => {
      this.keys.unshift(k); this.newKeyLabel = ''; this.toast.ok('API key created');
    });
  }
  del(k: any) {
    this.api.del(`/integrations/keys/${k.id}`).subscribe(() => {
      this.keys = this.keys.filter(x => x.id !== k.id); this.toast.ok('Key deleted');
    });
  }
  copy(t: string) {
    navigator.clipboard?.writeText(t).then(() => this.toast.ok('Copied'));
    // note: delete via DELETE verb below
  }
}
