import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, timeout } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private http: HttpClient) {}
  get<T>(path: string, timeoutMs?: number): Observable<T> {
    const o$ = this.http.get<T>(`/api${path}`);
    return timeoutMs ? o$.pipe(timeout({ first: timeoutMs })) : o$;
  }
  post<T>(path: string, body: any = {}, timeoutMs?: number): Observable<T> {
    const o$ = this.http.post<T>(`/api${path}`, body);
    return timeoutMs ? o$.pipe(timeout({ first: timeoutMs })) : o$;
  }
  del<T>(path: string): Observable<T> { return this.http.delete<T>(`/api${path}`); }
}
