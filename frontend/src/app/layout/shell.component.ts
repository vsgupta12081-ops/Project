import { Component, OnInit } from '@angular/core';
import { RouterOutlet, RouterLink, RouterLinkActive, Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { ThemeService } from '../core/theme.service';
import { ApiService } from '../core/api.service';
import { IconComponent } from '../core/icons';
import { signal } from '@angular/core';

interface NavItem { path: string; label: string; icon: string }

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  template: `
  <div class="shell">
    <aside class="sidebar" [class.open]="menuOpen()">
      <div class="brand"><span class="logo">🛟</span> DataRescue</div>
      <nav class="nav">
        @for (n of nav; track n.path) {
          <a [routerLink]="n.path" routerLinkActive="active" (click)="menuOpen.set(false)">
            <app-icon [name]="n.icon" /> {{ n.label }}
          </a>
        }
      </nav>
      <div class="side-foot">
        <span class="badge blue" style="margin-bottom:8px">Demo mode (simulated streaming)</span><br>
        v0.1.0 MVP
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" (click)="menuOpen.set(!menuOpen())"><app-icon name="menu" /></button>
        <span class="badge green"><span class="live-dot"></span> Live</span>
        <span class="muted" style="font-size:13px">{{ pageTitle }}</span>
        <div class="spacer"></div>
        <button class="icon-btn" (click)="theme.toggle()" title="Toggle theme">
          <app-icon [name]="theme.dark() ? 'sun' : 'moon'" />
        </button>
        <button class="icon-btn" routerLink="/alerts" title="Notifications">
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
export class ShellComponent implements OnInit {
  menuOpen = signal(false);
  unread = signal(0);
  pageTitle = 'Dashboard';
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
  ];

  constructor(public auth: AuthService, public theme: ThemeService, private api: ApiService, private router: Router) {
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
    this.api.get<any[]>('/alerts').subscribe(a => this.unread.set(a.filter(x => !x.read).length));
  }
}
