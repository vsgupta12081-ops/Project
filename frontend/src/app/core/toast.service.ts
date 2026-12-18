import { Injectable, signal } from '@angular/core';

export interface Toast { id: number; kind: 'ok' | 'err' | 'info'; text: string }
let nextId = 1;

@Injectable({ providedIn: 'root' })
export class ToastService {
  toasts = signal<Toast[]>([]);
  show(text: string, kind: Toast['kind'] = 'info') {
    const t = { id: nextId++, kind, text };
    this.toasts.update(list => [...list, t]);
    setTimeout(() => this.dismiss(t.id), 4200);
  }
  ok(t: string) { this.show(t, 'ok'); }
  err(t: string) { this.show(t, 'err'); }
  info(t: string) { this.show(t, 'info'); }
  dismiss(id: number) { this.toasts.update(list => list.filter(t => t.id !== id)); }
}
