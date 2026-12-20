import { Component, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { IconComponent } from '../../core/icons';
import { AuthService } from '../../core/auth.service';

interface AdminUser { id: number; email: string; name: string; role: string; created_at: string; last_login_at: string | null; login_count: number }
interface AdminData { users: AdminUser[]; totals: { users: number; logins: number; logins7d: number }; storage: { engine: string; persistent: boolean } }

@Component({
  selector: 'app-users',
  standalone: true,
  imports: [DatePipe, IconComponent],
  template: `
  <h1 class="page-title">Users</h1>
  <p class="page-sub">Registered accounts and sign-in activity. Admin only.</p>

  @if (denied) {
    <div class="card" style="max-width:480px"><app-icon name="shield" [size]="28" />
      <div style="margin-top:10px;font-weight:600">Admins only</div>
      <div class="muted" style="margin-top:4px;font-size:13px">You need an admin account to view this page.</div>
    </div>
  } @else if (data) {
    <div class="muted" style="font-size:12px;margin-bottom:12px">
      Data is stored in {{ data.storage.engine === 'postgres' ? 'Postgres' : 'SQLite' }}
      {{ data.storage.persistent ? '(persistent — survives restarts and redeploys)' : '(temporary)' }}.
    </div>
    <div class="grid grid-3" style="margin-bottom:16px">
      <div class="card kpi"><div class="k">Registered users</div><div class="v">{{ data.totals.users }}</div></div>
      <div class="card kpi"><div class="k">Total logins</div><div class="v">{{ data.totals.logins }}</div></div>
      <div class="card kpi"><div class="k">Logins (last 7 days)</div><div class="v">{{ data.totals.logins7d }}</div></div>
    </div>
    <div class="card">
      <table class="table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Signed up</th><th>Last login</th><th>Logins</th></tr></thead>
        <tbody>
          @for (u of data.users; track u.id) {
            <tr>
              <td style="font-weight:600">{{ u.name }}</td>
              <td class="muted">{{ u.email }}</td>
              <td><span class="badge" [class.green]="u.role==='admin'">{{ u.role }}</span></td>
              <td class="muted" style="font-size:12px;white-space:nowrap">{{ u.created_at | date:'MMM d, HH:mm' }}</td>
              <td class="muted" style="font-size:12px;white-space:nowrap">{{ u.last_login_at ? (u.last_login_at | date:'MMM d, HH:mm') : 'never' }}</td>
              <td>{{ u.login_count }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  } @else {
    <div class="card muted">Loading…</div>
  }
  `,
})
export class UsersComponent implements OnInit {
  data: AdminData | null = null;
  denied = false;
  constructor(private http: HttpClient, public auth: AuthService, private router: Router) {}
  ngOnInit() {
    if (this.auth.user()?.role !== 'admin') { this.denied = true; return; }
    this.http.get<AdminData>('/api/admin/users').subscribe({
      next: d => this.data = d,
      error: () => this.denied = true,
    });
  }
}
