import { Component, OnDestroy, OnInit, signal, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

interface Msg { role: 'user' | 'assistant'; content: string }

@Component({
  selector: 'app-assistant',
  standalone: true,
  imports: [FormsModule, DatePipe, IconComponent],
  template: `
  <div style="max-width:860px;margin:0 auto">
    <h1 class="page-title">AI Assistant</h1>
    <p class="page-sub">Ask about your data, incidents and pipeline health. Powered by Gemini{{ gemini ? '' : ' (simulated answers — set GEMINI_API_KEY for real AI)' }}.</p>

    <div class="card" style="display:flex;flex-direction:column;height:62vh">
      <div style="flex:1;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:6px">
        @for (m of messages(); track $index) {
          <div class="row" [style.flex-direction]="m.role === 'user' ? 'row-reverse' : 'row'" style="display:flex">
            <div style="max-width:78%;padding:12px 16px;border-radius:14px;font-size:13.5px;line-height:1.55;white-space:pre-wrap"
                 [style.background]="m.role === 'user' ? 'linear-gradient(135deg,var(--primary),var(--primary-2))' : 'var(--bg-soft)'"
                 [style.color]="m.role === 'user' ? '#fff' : 'var(--text)'"
                 [style.border-bottom-right-radius]="m.role === 'user' ? '4px' : '14px'"
                 [style.border-bottom-left-radius]="m.role === 'assistant' ? '4px' : '14px'">
              {{ m.content }}
            </div>
          </div>
        } @empty {
          <div class="empty" style="margin:auto">
            <app-icon name="bot" />
            <div><strong>DataRescue Assistant</strong></div>
            <div class="muted" style="font-size:13px;margin-top:6px">I can explain incidents, summarize your data quality and suggest fixes.</div>
          </div>
        }
        @if (sending()) { <div class="muted" style="font-size:12px"><span class="spinner"></span> thinking…</div> }
      </div>

      <div class="chip-row" style="padding:10px 0;border-top:1px solid var(--border)">
        <button class="btn btn-sm" [disabled]="sending()" (click)="quick('Explain the last incident for the active source: root cause and suggested fix.')">Explain this incident</button>
        <button class="btn btn-sm" [disabled]="sending()" (click)="quick('Summarize the active source: row count, quality score, top issues and quarantined rows.')">Summarize my data</button>
        <button class="btn btn-sm" [disabled]="sending()" (click)="quick('What should I fix first in the active source, and why?')">Latest failures</button>
        <button class="btn btn-sm" [disabled]="sending()" (click)="quick('Explain the last incident for the active source.')">Recommendations</button>
      </div>

      <div class="row" style="gap:10px">
        <input class="input" [(ngModel)]="input" placeholder="Ask about incidents, data quality, recovery…" (keyup.enter)="send()" [disabled]="sending()" />
        <button class="btn btn-primary" (click)="send()" [disabled]="sending() || !input.trim()"><app-icon name="send" [size]="16" /></button>
      </div>
    </div>
  </div>
  `,
})
export class AssistantComponent implements OnInit {
  messages = signal<Msg[]>([]);
  input = '';
  sending = signal(false);
  gemini = false; aiStatus: any = null; src = inject(SourceService);
  constructor(private api: ApiService, private toast: ToastService) {}

  ngOnInit() {
    this.api.get<any>('/ai/status').subscribe(s => { this.aiStatus = s; this.gemini = s.configured && s.working; });
    this.api.get<any[]>('/ai/history').subscribe(h => {
      if (h?.length) this.messages.set(h.map(m => ({ role: m.role as any, content: m.content })));
    });
  }
  quick(text: string) { this.input = text; this.send(); }
  send() {
    const text = this.input.trim();
    if (!text || this.sending()) return;
    this.input = '';
    const history = [...this.messages(), { role: 'user' as const, content: text }];
    this.messages.set(history);
    this.sending.set(true);
    this.api.post<{ reply: string }>('/ai/chat', { messages: history, source: this.src.activeId() }, 20000).subscribe({
      next: r => { this.messages.update(m => [...m, { role: 'assistant', content: r.reply }]); this.sending.set(false); },
      error: () => {
        this.sending.set(false);
        this.messages.update(m => [...m, { role: 'assistant', content: 'AI is busy, showing a built-in summary. Try again shortly.' }]);
      },
    });
  }
}
