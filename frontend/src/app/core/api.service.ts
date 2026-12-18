import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private http: HttpClient) {}
  get<T>(path: string): Observable<T> { return this.http.get<T>(`/api${path}`); }
  post<T>(path: string, body: any = {}): Observable<T> { return this.http.post<T>(`/api${path}`, body); }
  del<T>(path: string): Observable<T> { return this.http.delete<T>(`/api${path}`); }
}
