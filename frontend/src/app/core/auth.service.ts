import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';

export interface User { id: number; email: string; name: string; role: string }
interface AuthResponse { token: string; user: User }

@Injectable({ providedIn: 'root' })
export class AuthService {
  private tokenKey = 'dr_token';
  user = signal<User | null>(this.loadUser());

  constructor(private http: HttpClient, private router: Router) {}

  private loadUser(): User | null {
    try { return JSON.parse(localStorage.getItem('dr_user') || 'null'); } catch { return null; }
  }
  get token(): string | null { return localStorage.getItem(this.tokenKey); }
  get isLoggedIn(): boolean { return !!this.token; }

  private save(res: AuthResponse) {
    localStorage.setItem(this.tokenKey, res.token);
    localStorage.setItem('dr_user', JSON.stringify(res.user));
    this.user.set(res.user);
  }

  login(email: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>('/api/auth/login', { email, password }).pipe(tap(r => this.save(r)));
  }
  signup(email: string, name: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>('/api/auth/signup', { email, name, password }).pipe(tap(r => this.save(r)));
  }
  demoLogin(): Observable<AuthResponse & { demo?: boolean }> {
    return this.http.post<AuthResponse & { demo?: boolean }>('/api/auth/demo', {}).pipe(tap(r => this.save(r)));
  }
  logout() {
    localStorage.removeItem(this.tokenKey);
    localStorage.removeItem('dr_user');
    this.user.set(null);
    this.router.navigate(['/']);
  }
}
