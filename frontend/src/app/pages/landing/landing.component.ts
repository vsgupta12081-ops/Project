import { Component } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
  <div class="landing">
    <nav class="row" style="justify-content:space-between">
      <div class="brand" style="padding:0"><span class="logo">🛟</span> DataRescue</div>
      <div class="row">
        <button class="icon-btn" (click)="theme.toggle()"><app-icon [name]="theme.dark() ? 'sun' : 'moon'" /></button>
        @if (auth.isLoggedIn) {
          <a class="btn btn-primary" routerLink="/dashboard">Open Dashboard</a>
        } @else {
          <a class="btn" routerLink="/login">Log in</a>
          <a class="btn btn-primary" (click)="demo()">Demo Login</a>
        }
      </div>
    </nav>

    <section class="hero">
      <div>
        <span class="badge blue" style="margin-bottom:16px"><app-icon name="zap" [size]="12" /> AI-powered pipeline rescue</span>
        <h1>Your data pipelines break.<br><span class="grad">We detect, explain &amp; auto-recover.</span></h1>
        <p>DataRescue monitors batch and real-time pipelines, catches failures, duplicates, schema drift and anomalies — then uses Gemini AI to explain root causes and automatically recover. Analyze CSVs like Power BI, all on one live dashboard.</p>
        <div class="hero-actions">
          @if (auth.isLoggedIn) {
            <a class="btn btn-primary" routerLink="/dashboard" style="font-size:15px;padding:12px 22px">Launch Dashboard →</a>
          } @else {
            <a class="btn btn-primary" routerLink="/login" style="font-size:15px;padding:12px 22px">Launch Dashboard →</a>
            <button class="btn" style="font-size:15px;padding:12px 22px" (click)="demo()">Try Demo Login</button>
          }
        </div>
        <div class="chip-row" style="margin-top:26px">
          <span class="badge green">Real-time monitoring</span>
          <span class="badge yellow">Auto recovery</span>
          <span class="badge red">Approval queue</span>
          <span class="badge gray">CSV analytics</span>
        </div>
      </div>
      <div class="hero-visual">
        <div class="hero-card">
          <div class="row" style="justify-content:space-between;margin-bottom:8px">
            <strong>ecommerce-orders</strong><span class="badge green"><span class="live-dot"></span> healthy</span>
          </div>
          <div class="mini-kpi"><span class="muted">Throughput</span><strong>1,284 rec/min</strong></div>
          <div class="mini-kpi"><span class="muted">Latency p95</span><strong>142 ms</strong></div>
          <div class="mini-kpi"><span class="muted">Lag</span><strong>0.3 s</strong></div>
          <div class="mini-kpi"><span class="muted">Quarantined</span><strong style="color:var(--yellow)">12 records</strong></div>
          <div class="mini-kpi"><span class="muted">Recovery</span><strong style="color:var(--green)">auto · 3/3 retries</strong></div>
          <div style="margin-top:14px;height:56px;display:flex;align-items:flex-end;gap:4px">
            @for (h of bars; track $index) {
              <div [style.height.%]="h" style="flex:1;border-radius:3px;background:linear-gradient(180deg,var(--primary),var(--primary-2))"></div>
            }
          </div>
        </div>
        <div class="hero-card" style="position:absolute;bottom:-26px;left:-30px;max-width:250px;animation-delay:-3s;padding:14px 16px">
          <div class="row"><app-icon name="bot" [size]="16" /><strong style="font-size:13px">AI Assistant</strong></div>
          <p class="muted" style="font-size:12px;margin:8px 0 0">"Schema drift detected on orders feed — safe repair applied, risky schema change sent to approval queue."</p>
        </div>
      </div>
    </section>

    <section class="features">
      @for (f of features; track f.title) {
        <div class="card feature">
          <div class="ic"><app-icon [name]="f.icon" /></div>
          <h3>{{ f.title }}</h3>
          <p>{{ f.text }}</p>
        </div>
      }
    </section>

    <section style="max-width:960px;margin:40px auto 0;padding:0 20px">
      <h2 style="text-align:center;margin-bottom:6px">How it works</h2>
      <p class="muted" style="text-align:center;margin-bottom:24px">One pipeline, two modes — this site simulates the stream; Docker runs the real thing.</p>
      <div class="card" style="padding:22px">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px">
          @for (s of flow; track s.label; let last = $last) {
            <div style="display:flex;align-items:center;gap:10px">
              <div style="text-align:center;min-width:110px">
                <div class="badge {{ s.color }}" style="font-size:12px">{{ s.label }}</div>
                <div class="muted" style="font-size:11px;margin-top:4px">{{ s.sub }}</div>
              </div>
              @if (!last) { <span style="color:var(--muted);font-size:18px">→</span> }
            </div>
          }
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:22px">
          <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:14px">
            <strong style="font-size:13px"><app-icon name="zap" [size]="13" /> Live demo (this site)</strong>
            <p class="muted" style="font-size:12px;margin:6px 0 0">Built-in engine emits live events every ~1.5 s and runs the same checks + auto-recovery. No Kafka/Spark needed — perfect for free hosting.</p>
          </div>
          <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:14px">
            <strong style="font-size:13px"><app-icon name="database" [size]="13" /> Full mode (Docker)</strong>
            <p class="muted" style="font-size:12px;margin:6px 0 0"><code>docker compose -f docker-compose.full.yml up</code> runs real Kafka + PySpark Structured Streaming doing the checks, feeding the same backend.</p>
          </div>
        </div>
      </div>
    </section>
    <div class="landing-foot">DataRescue · the public site runs on a simulated live stream · set GEMINI_API_KEY for real AI explanations</div>
  </div>`,
})
export class LandingComponent {
  bars = [40, 60, 45, 75, 55, 85, 65, 90, 70, 95, 60, 80, 50, 72, 88, 62];
  features = [
    { icon: 'activity', title: 'Live Monitoring', text: 'Throughput, latency and lag streamed to your dashboard in real time via WebSocket.' },
    { icon: 'refresh-cw', title: 'Auto Recovery', text: 'Retries failed batches, quarantines bad records, applies safe repairs and restarts jobs automatically.' },
    { icon: 'bot', title: 'Gemini AI Explanations', text: 'Root-cause explanations and fix recommendations for every incident.' },
    { icon: 'file-spreadsheet', title: 'CSV Analytics', text: 'Power BI-style analysis: auto charts, quality score, exports — works fully online.' },
    { icon: 'shield-check', title: 'Approval Queue', text: 'Risky actions like schema changes or deletions wait for your explicit approval.' },
    { icon: 'bell', title: 'Alerts & Webhooks', text: 'In-app alerts plus outbound webhook notifications for your team.' },
  ];
  flow = [
    { label: 'Events', sub: 'feeder / your app', color: 'blue' },
    { label: 'Kafka', sub: 'buffered topic', color: 'gray' },
    { label: 'Spark', sub: 'quality checks', color: 'yellow' },
    { label: 'Backend', sub: 'recover + AI', color: 'green' },
    { label: 'Dashboard', sub: 'live UI', color: 'blue' },
  ];
  constructor(public auth: AuthService, public theme: ThemeService, private toast: ToastService, private router: Router) {}
  demo() {
    this.auth.demoLogin().subscribe({
      next: () => { this.toast.ok('Demo login successful'); this.router.navigate(['/dashboard']); },
      error: () => this.toast.err('Demo login failed - is the backend running?'),
    });
  }
}
