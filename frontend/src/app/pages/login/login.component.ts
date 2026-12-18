import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent],
  template: `
  <div class="auth-wrap">
    <div class="card auth-card">
      <div class="row" style="margin-bottom:20px"><span class="logo" style="width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:linear-gradient(135deg,var(--primary),var(--primary-2));color:#fff;font-size:20px">🛟</span>
        <div><h1 style="margin:0">DataRescue</h1><div class="sub">Pipeline monitoring &amp; auto recovery</div></div>
      </div>

      <div class="chip-row" style="margin-bottom:8px">
        <button class="btn btn-sm" [class.btn-primary]="mode() === 'login'" (click)="mode.set('login')">Sign in</button>
        <button class="btn btn-sm" [class.btn-primary]="mode() === 'signup'" (click)="mode.set('signup')">Sign up</button>
      </div>

      @if (mode() === 'signup') {
        <label class="f">Name</label>
        <input class="input" [(ngModel)]="name" placeholder="Your name" />
      }
      <label class="f">Email</label>
      <input class="input" type="email" [(ngModel)]="email" placeholder="you@company.com" (keyup.enter)="submit()" />
      <label class="f">Password</label>
      <input class="input" type="password" [(ngModel)]="password" placeholder="••••••••" (keyup.enter)="submit()" />

      <button class="btn btn-primary" style="width:100%;justify-content:center;margin-top:18px;padding:12px" [disabled]="loading()" (click)="submit()">
        @if (loading()) { <span class="spinner"></span> } {{ mode() === 'login' ? 'Sign in' : 'Create account' }}
      </button>

      <div class="row" style="margin:14px 0"><div style="flex:1;height:1px;background:var(--border)"></div><span class="muted" style="font-size:11px">OR</span><div style="flex:1;height:1px;background:var(--border)"></div></div>
      <button class="btn" style="width:100%;justify-content:center" (click)="demo()">
        <app-icon name="zap" [size]="15" /> Continue with Demo Login
      </button>

      <div class="auth-alt"><a routerLink="/">← Back to home</a></div>
    </div>
  </div>`,
})
export class LoginComponent {
  mode = signal<'login' | 'signup'>('login');
  email = ''; password = ''; name = '';
  loading = signal(false);
  constructor(private auth: AuthService, private router: Router, private toast: ToastService, public theme: ThemeService) {}

  submit() {
    if (!this.email || !this.password) { this.toast.err('Email and password required'); return; }
    this.loading.set(true);
    const req = this.mode() === 'login'
      ? this.auth.login(this.email, this.password)
      : this.auth.signup(this.email, this.name, this.password);
    req.subscribe({
      next: () => { this.toast.ok('Welcome to DataRescue'); this.router.navigate(['/dashboard']); },
      error: (e) => { this.loading.set(false); this.toast.err(e.error?.error || 'Authentication failed'); },
    });
  }
  demo() {
    this.auth.demoLogin().subscribe({
      next: () => { this.toast.ok('Demo login successful'); this.router.navigate(['/dashboard']); },
      error: () => this.toast.err('Demo login failed - is the backend running?'),
    });
  }
}
