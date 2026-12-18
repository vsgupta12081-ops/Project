import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { ApiService } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, DatePipe, IconComponent],
  template: `
  <h1 class="page-title">Settings</h1>
  <p class="page-sub">Profile, appearance and alert preferences.</p>

  <div class="grid" style="grid-template-columns: 1fr 1fr; gap:16px;max-width:1000px" class="resp2">
    <div class="card">
      <strong>Profile</strong>
      <div style="margin-top:14px">
        <label class="f">Name</label>
        <input class="input" [(ngModel)]="name" />
        <label class="f">Email</label>
        <input class="input" [value]="auth.user()?.email" disabled />
        <button class="btn btn-primary btn-sm" style="margin-top:14px" (click)="saveProfile()">Save profile</button>
      </div>
    </div>

    <div class="card">
      <strong>Appearance</strong>
      <div class="row" style="margin-top:14px;justify-content:space-between">
        <div><div style="font-size:13px;font-weight:600">Dark mode</div><div class="muted" style="font-size:12px">Toggle the dashboard theme</div></div>
        <button class="btn btn-sm" (click)="theme.toggle()"><app-icon [name]="theme.dark() ? 'sun' : 'moon'" [size]="15" /> {{ theme.dark() ? 'Dark' : 'Light' }}</button>
      </div>
      <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border)">
        <div style="font-size:13px;font-weight:600">Deployment mode</div>
        <div class="muted" style="font-size:12px;margin-top:4px">Simulated live stream — real Kafka + Spark available in full mode via Docker Compose.</div>
      </div>
    </div>

    <div class="card">
      <strong>Notifications</strong>
      <div class="row" style="margin-top:14px;justify-content:space-between">
        <div><div style="font-size:13px;font-weight:600">Alert webhook</div><div class="muted" style="font-size:12px">POST incident alerts to an external URL — set WEBHOOK_URL env var on the server.</div></div>
        <span class="badge gray">env-configured</span>
      </div>
      <div class="row" style="margin-top:14px;justify-content:space-between">
        <div><div style="font-size:13px;font-weight:600">Gemini AI</div><div class="muted" style="font-size:12px">Real AI explanations when GEMINI_API_KEY is set.</div></div>
        <span class="badge" [class.green]="gemini" [class.gray]="!gemini">{{ gemini ? 'configured' : 'simulated answers' }}</span>
      </div>
    </div>

    <div class="card">
      <strong>Account</strong>
      <div class="muted" style="font-size:12px;margin-top:10px">Signed in as <strong>{{ auth.user()?.email }}</strong></div>
      <button class="btn btn-sm btn-danger" style="margin-top:14px" (click)="auth.logout()"><app-icon name="log-out" [size]="14" /> Log out</button>
    </div>
  </div>
  `,
  styles: [`@media (max-width: 900px){ .resp2{grid-template-columns:1fr !important} }`],
})
export class SettingsComponent implements OnInit {
  name = '';
  gemini = false; aiStatus: any = null;
  constructor(public auth: AuthService, public theme: ThemeService, private api: ApiService, private toast: ToastService) {}
  ngOnInit() { this.name = this.auth.user()?.name || ''; this.api.get<any>('/ai/status').subscribe(s => { this.aiStatus = s; this.gemini = s.configured && s.working; }); }
  saveProfile() {
    // profile update endpoint can be added; for MVP just confirm
    this.toast.info('Profile saved locally (server-side update coming soon)');
  }
}
