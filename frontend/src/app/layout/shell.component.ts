import { Component, OnInit, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterOutlet, RouterLink, RouterLinkActive, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';
import { ThemeService } from '../core/theme.service';
import { ApiService } from '../core/api.service';
import { SourceService } from '../core/source.service';
import { ToastService } from '../core/toast.service';
import { IconComponent } from '../core/icons';
import { signal } from '@angular/core';

interface NavItem { path: string; label: string; icon: string; admin?: boolean }

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, FormsModule],
  template: `
  <div class="shell">
    @if (dbAlert(); as msg) {
      <div style="background:#dc2626;color:#fff;text-align:center;font-size:13px;padding:8px 12px;font-weight:600">
        {{ msg }}
      </div>
    }
    <aside class="sidebar" [class.open]="menuOpen()">
      <div class="brand"><span class="logo">🛟</span> DataRescue</div>
      <nav class="nav">
        @for (n of nav; track n.path) {
          @if (!n.admin || auth.user()?.role === 'admin') {
          <a [routerLink]="n.path" routerLinkActive="active" [title]="n.label" [attr.aria-label]="n.label" (click)="menuOpen.set(false)">
            <app-icon [name]="n.icon" /> {{ n.label }}
          </a>
          }
        }
      </nav>
      <div class="side-foot">
        v0.1.0 MVP
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" (click)="menuOpen.set(!menuOpen())" aria-label="Menu" title="Menu"><app-icon name="menu" /></button>
        <span class="badge green"><span class="live-dot"></span> Live</span>
        <span class="muted" style="font-size:13px">{{ pageTitle }}</span>
        <div class="spacer"></div>
        <!-- active data source selector -->
        <div class="row" style="gap:6px">
          <select class="input" style="width:auto;max-width:220px;padding:5px 8px;font-size:12px"
                  [ngModel]="src.activeId()" (ngModelChange)="src.select($event ? +$event : null)"
                  title="Active data source">
            <option [ngValue]="null">No source selected</option>
            @for (s of src.sources(); track s.id) {
              <option [ngValue]="s.id">{{ s.name }} · {{ src.typeLabel(s.type) }}@if (s.rows) { · {{ s.rows }} rows }</option>
            }
          </select>
          @if (src.active(); as a) {
            <button class="icon-btn" aria-label="Remove source" title="Remove source: {{ a.name }} ({{ src.typeLabel(a.type) }}, {{ a.rows }} rows, {{ a.created_at }})" (click)="src.remove(a.id)"><app-icon name="x" [size]="14" /></button>
          }
          <label class="icon-btn" aria-label="Add file as source" title="Add file as source" style="cursor:pointer">
            <app-icon name="upload" [size]="15" />
            <input type="file" accept=".csv,.xlsx,.xls,.json" hidden (change)="addFile($event)" />
          </label>
        </div>
        <button class="icon-btn" (click)="theme.toggle()" aria-label="Toggle theme" title="Toggle theme">
          <app-icon [name]="theme.dark() ? 'sun' : 'moon'" />
        </button>
        <button class="icon-btn" routerLink="/alerts" aria-label="Notifications" title="Notifications">
          <app-icon name="bell" />
          @if (unread() > 0) { <span class="dot"></span> }
        </button>
        <div class="avatar" [title]="auth.user()?.email">{{ initials() }}</div>
        <button class="btn btn-sm" (click)="auth.logout()"><app-icon name="log-out" [size]="14" /> Logout</button>
      </header>
      <main class="content"><router-outlet /></main>
    </div>
  </div>`,
})
export class ShellComponent implements OnInit, OnDestroy {
  menuOpen = signal(false);
  unread = signal(0);
  pageTitle = 'Dashboard';
  dbAlert = signal<string | null>(null);
  private healthTimer: any;
  nav: NavItem[] = [
    { path: '/dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
    { path: '/pipelines', label: 'Pipelines', icon: 'git-branch' },
    { path: '/monitoring', label: 'Live Monitoring', icon: 'activity' },
    { path: '/csv-analyzer', label: 'CSV Analyzer', icon: 'file-spreadsheet' },
    { path: '/quality', label: 'Data Quality', icon: 'shield-check' },
    { path: '/incidents', label: 'Incidents', icon: 'alert-triangle' },
    { path: '/assistant', label: 'AI Assistant', icon: 'bot' },
    { path: '/recovery', label: 'Auto Recovery', icon: 'refresh-cw' },
    { path: '/quarantine', label: 'Quarantine', icon: 'package-x' },
    { path: '/alerts', label: 'Alerts', icon: 'bell' },
    { path: '/analytics', label: 'Analytics', icon: 'bar-chart' },
    { path: '/reports', label: 'Reports', icon: 'file-text' },
    { path: '/history', label: 'History', icon: 'history' },
    { path: '/simulator', label: 'Data Simulator', icon: 'flask-conical' },
    { path: '/integrations', label: 'Integrations', icon: 'plug' },
    { path: '/settings', label: 'Settings', icon: 'settings' },
    { path: '/users', label: 'Users', icon: 'users', admin: true },
  ];

  constructor(public auth: AuthService, public theme: ThemeService, public src: SourceService, private api: ApiService, private toast: ToastService, private router: Router, private http: HttpClient) {
    this.router.events.subscribe(() => {
      const item = this.nav.find(n => this.router.url.startsWith(n.path));
      if (item) this.pageTitle = item.label;
    });
  }
  initials() {
    const n = this.auth.user()?.name || this.auth.user()?.email || '?';
    return n.split(/\s|@/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('');
  }
  ngOnInit() {
    this.src.load();
    this.api.get<any[]>('/alerts' + this.src.q()).subscribe(a => this.unread.set(a.filter(x => !x.read).length));
    this.checkHealth();
    this.healthTimer = setInterval(() => this.checkHealth(), 60000);
  }
  ngOnDestroy() { clearInterval(this.healthTimer); }
  private checkHealth() {
    this.http.get<any>('/health').subscribe({
      next: h => {
        const d = h?.database;
        this.dbAlert.set(d && (d.degraded || d.ok === false)
          ? `Database not connected: ${d.reason || 'unavailable'} — retrying automatically` : null);
      },
      error: () => {},
    });
  }
  async addFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!f) return;
    try {
      const res = await this.src.upload(f);
      const s = res?.source;
      this.toast.ok(s ? `Source "${s.name}" added (${s.rows} rows)` : 'Upload failed');
    } catch (e: any) { this.toast.err(e?.error?.error || 'Upload failed — use CSV, Excel (.xlsx/.xls) or JSON, max 10 MB'); }
  }
}
