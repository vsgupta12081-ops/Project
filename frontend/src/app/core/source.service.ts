import { Injectable, computed, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface Source {
  id: number; name: string; type: 'file' | 'stream' | 'simulated';
  filename?: string; rows: number; cols: number; quality: number | null;
  status: string; created_at: string; uploaded_at?: string;
}

const LS_KEY = 'dr_active_source';

@Injectable({ providedIn: 'root' })
export class SourceService {
  sources = signal<Source[]>([]);
  activeId = signal<number | null>(this.readStored());
  loaded = signal(false);

  active = computed(() => this.sources().find(s => s.id === this.activeId()) || null);

  constructor(private http: HttpClient) {}

  private readStored(): number | null {
    const v = +(localStorage.getItem(LS_KEY) || '0');
    return v || null;
  }
  private store() { localStorage.setItem(LS_KEY, String(this.activeId() ?? '')); }

  /** query suffix for API calls, e.g. q() -> '?source=3' or '' */
  q(): string { return this.activeId() ? `?source=${this.activeId()}` : ''; }
  /** ampersand variant when other params exist */
  qa(): string { return this.activeId() ? `&source=${this.activeId()}` : ''; }

  async load() {
    try {
      const list = await firstValueFrom(this.http.get<Source[]>('/api/sources'));
      this.sources.set(list || []);
      if (this.activeId() && !list?.some(s => s.id === this.activeId())) this.select(null);
    } catch { this.sources.set([]); }
    this.loaded.set(true);
  }

  select(id: number | null) { this.activeId.set(id); this.store(); }

  async remove(id: number) {
    try { await firstValueFrom(this.http.delete(`/api/sources/${id}`)); } catch {}
    if (this.activeId() === id) this.select(null);
    await this.load();
  }

  async upload(file: File): Promise<any | null> {
    const fd = new FormData();
    fd.append('file', file);
    const res: any = await firstValueFrom(this.http.post('/api/sources/upload', fd));
    await this.load();
    if (res?.source) this.select(res.source.id);
    return res || null;
  }

  /** load a bundled sample file as a normal "sample-…" file source */
  async loadSample(name: 'sales' | 'students' | 'bank' = 'sales') {
    const blob = await firstValueFrom(this.http.get(`samples/${name}.csv`, { responseType: 'blob' }));
    return this.upload(new File([blob], `sample-${name}.csv`, { type: 'text/csv' }));
  }

  typeLabel(t?: string) { return t === 'file' ? 'File' : t === 'stream' ? 'Live stream' : t === 'simulated' ? 'Simulated' : '—'; }
}
