import { Injectable, signal } from '@angular/core';

export interface LiveEvent { topic: string; ts: number; payload: any }
export interface Metrics { processed: number; quarantined: number; duplicates: number; bad: number; latencyMs: number; pipeline?: string }

@Injectable({ providedIn: 'root' })
export class LiveService {
  connected = signal(false);
  metrics = signal<Metrics>({ processed: 0, quarantined: 0, duplicates: 0, bad: 0, latencyMs: 0 });
  events = signal<LiveEvent[]>([]);
  throughputSeries = signal<number[]>([]); // rec/min, rolling
  latencySeries = signal<number[]>([]);    // ms, rolling

  private ws?: WebSocket;
  private retry = 0;
  private lastProcessed = 0;
  private lastTs = 0;

  connect() {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.onopen = () => { this.connected.set(true); this.retry = 0; };
    this.ws.onclose = () => {
      this.connected.set(false);
      setTimeout(() => this.connect(), Math.min(15000, 1000 * ++this.retry));
    };
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        this.handle(msg.topic, msg.payload, msg.ts);
      } catch { /* ignore */ }
    };
  }

  private handle(topic: string, payload: any, ts: number) {
    if (topic === 'metrics') {
      const prevP = this.lastProcessed, prevT = this.lastTs;
      this.lastProcessed = payload.processed ?? prevP;
      this.lastTs = ts;
      if (prevT && payload.processed > prevP) {
        const perMin = ((payload.processed - prevP) / (ts - prevT)) * 60000;
        this.throughputSeries.update(s => [...s.slice(-59), Math.round(perMin)]);
      }
      this.latencySeries.update(s => [...s.slice(-59), payload.latencyMs ?? 0]);
      this.metrics.set({ ...this.metrics(), ...payload });
    } else if (topic === 'record') {
      this.events.update(e => [{ topic, ts, payload }, ...e].slice(0, 120));
    } else {
      this.events.update(e => [{ topic, ts, payload }, ...e].slice(0, 120));
    }
  }

  disconnect() { this.ws?.close(); this.ws = undefined; }
}
