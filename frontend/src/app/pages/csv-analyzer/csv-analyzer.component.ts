import { DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Chart, registerables } from 'chart.js';
import { ApiService } from '../../core/api.service';
import { SourceService } from '../../core/source.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../core/icons';

Chart.register(...registerables);

interface Col { name: string; index: number; type: string; missing: number; unique: number; total: number; sample: string[]; min?: number; max?: number; mean?: number }
interface Analysis {
  filename: string; rows: number; returnedRows: number; truncated: boolean;
  headers: string[]; data: any[][]; columns: Col[]; quality: number;
  issues: { missingCells: number; duplicateRows: number; emptyColumns: string[] };
}

const PALETTE = ['#4f7cff', '#7c5cff', '#22c55e', '#eab308', '#ef4444', '#3b82f6', '#ec4899', '#14b8a6', '#f97316', '#84cc16'];

@Component({
  selector: 'app-csv-analyzer',
  standalone: true,
  imports: [FormsModule, IconComponent, DecimalPipe],
  template: `
  <h1 class="page-title">CSV Analyzer</h1>
  <p class="page-sub">Power BI-style analytics — drop a CSV, Excel or JSON file and get instant charts &amp; quality insights.</p>

  @if (!result()) {
    <div class="card" style="max-width:760px;margin:0 auto;text-align:center;padding:50px 30px"
         (dragover)="dragging.set(true)" (dragleave)="dragging.set(false)"
         (drop)="onDrop($event)" [style.border-color]="dragging() ? 'var(--primary)' : ''">
      <app-icon name="upload" [size]="44" />
      <h2 style="margin:14px 0 6px">Drop your file here</h2>
      <p class="muted" style="margin:0 0 20px">CSV, Excel (.xlsx) or JSON — analyzed locally on our servers, nothing stored.</p>
      <div class="row" style="justify-content:center">
        <label class="btn btn-primary" style="cursor:pointer">
          Browse files
          <input type="file" accept=".csv,.xlsx,.xls,.json" hidden (change)="onFile($event)" />
        </label>
      </div>
      <div class="row" style="justify-content:center;margin-top:26px;gap:10px">
        <span class="muted" style="font-size:12px;align-self:center">Try sample data:</span>
        @for (s of samples; track s.file) {
          <button class="btn btn-sm" [disabled]="loading()" (click)="loadSample(s.file)">{{ s.label }}</button>
        }
      </div>
      @if (loading()) { <div class="row" style="justify-content:center;margin-top:24px"><span class="spinner"></span><span class="muted" style="margin-left:10px">Analyzing…</span></div> }
    </div>
  } @else {
    <!-- summary bar -->
    <div class="card" style="margin-bottom:16px">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:14px">
        <div>
          <strong style="font-size:16px">{{ result()!.filename }}</strong>
          <div class="muted" style="font-size:12px;margin-top:3px">
            {{ result()!.rows | number }} rows × {{ result()!.headers.length }} columns
            @if (result()!.truncated) { <span class="badge yellow">truncated for charts</span> }
          </div>
        </div>
        <div class="row" style="gap:20px">
          <div style="text-align:center"><div class="muted" style="font-size:11px">QUALITY SCORE</div>
            <div [style.color]="qualityColor()" style="font-size:30px;font-weight:800">{{ result()!.quality }}</div></div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            @if (result()!.issues.duplicateRows) { <span class="badge yellow">{{ result()!.issues.duplicateRows }} dup rows</span> }
            @for (e of result()!.issues.emptyColumns; track e) { <span class="badge red">empty: {{ e }}</span> }
            @if (result()!.issues.missingCells) { <span class="badge gray">{{ result()!.issues.missingCells }} missing cells</span> }
          </div>
          <button class="btn btn-sm" (click)="reset()"><app-icon name="x" [size]="13" /> New file</button>
        </div>
      </div>
      <div style="height:8px;border-radius:99px;background:var(--bg-soft);margin-top:14px;overflow:hidden">
        <div [style.width.%]="result()!.quality" [style.background]="qualityColor()" style="height:100%;transition:width .6s"></div>
      </div>
    </div>

    <div class="grid" style="grid-template-columns: 1.5fr 1fr; gap:16px" class="resp2">
      <!-- auto charts -->
      <div>
        <div class="card" style="margin-bottom:16px">
          <div class="row" style="justify-content:space-between;margin-bottom:12px">
            <strong>Auto-generated charts</strong>
            <button class="btn btn-sm" (click)="exportAllPng()"><app-icon name="download" [size]="13" /> PNGs</button>
          </div>
          <div class="grid g2">
            @for (c of autoCharts(); track c.id) {
              <div class="card" style="padding:14px">
                <div class="row" style="justify-content:space-between;margin-bottom:8px">
                  <span style="font-size:12px;font-weight:700" class="muted">{{ c.title }}</span>
                  @if (c.canvasId) {
                    <button class="btn btn-sm" style="padding:2px 8px" title="Download PNG" (click)="exportPng(c.canvasId, c.title)"><app-icon name="download" [size]="12" /></button>
                  }
                </div>
                @if (c.canvasId) { <div style="height:190px;position:relative"><canvas [id]="c.canvasId"></canvas></div> }
                @else {
                  <div style="height:190px;overflow:auto"><table class="table" style="font-size:11px">
                    <tr><th></th>@for (h of c.heatCols; track h) { <th>{{ h }}</th> }</tr>
                    @for (row of c.heatRows; track $index) {
                      <tr><td class="muted">{{ row.label }}</td>
                        @for (v of row.vals; track $index) {
                          <td [style.background]="heatBg(v)" [style.color]="heatFg(v)" style="text-align:center">{{ v }}</td>
                        }
                      </tr>
                    }
                  </table></div>
                }
              </div>
            }
          </div>
        </div>

        <!-- chart builder -->
        <div class="card">
          <strong>Chart builder</strong>
          <p class="muted" style="font-size:12px;margin:4px 0 12px">Pick columns, chart type and filters — like Power BI slicers.</p>
          <div class="grid g3">
            <div><label class="f">Category / X</label>
              <select class="input" [(ngModel)]="bx" (change)="drawCustom()"><option value="">— row index —</option>@for (c of catCols(); track c.index) { <option [value]="c.index">{{ c.name }}</option> }</select></div>
            <div><label class="f">Value / Y</label>
              <select class="input" [(ngModel)]="by" (change)="drawCustom()"><option value="">— count —</option>@for (c of numCols(); track c.index) { <option [value]="c.index">{{ c.name }}</option> }</select></div>
            <div><label class="f">Chart type</label>
              <select class="input" [(ngModel)]="btype" (change)="drawCustom()">
                <option value="bar">Bar</option><option value="line">Line</option><option value="area">Area</option>
                <option value="pie">Pie</option><option value="donut">Donut</option><option value="scatter">Scatter</option>
              </select></div>
            <div><label class="f">Filter column</label>
              <select class="input" [(ngModel)]="fcol" (change)="onFilterCol()"><option value="">— none —</option>@for (c of result()!.columns; track c.index) { <option [value]="c.index">{{ c.name }}</option> }</select></div>
            <div><label class="f">Filter value</label>
              <select class="input" [(ngModel)]="fval" (change)="drawCustom()" [disabled]="fcol === ''"><option value="">— all —</option>@for (v of filterValues(); track v) { <option [value]="v">{{ v }}</option> }</select></div>
            <div style="align-self:end"><button class="btn btn-primary" style="width:100%;justify-content:center" (click)="drawCustom()"><app-icon name="bar-chart" [size]="15" /> Draw chart</button></div>
          </div>
          <div style="height:280px;margin-top:16px;position:relative"><canvas id="custom-chart"></canvas></div>
        </div>
      </div>

      <!-- right column -->
      <div>
        <div class="card" style="margin-bottom:16px">
          <strong>Data quality</strong>
          <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;max-height:280px;overflow:auto">
            @for (c of result()!.columns; track c.index) {
              <div>
                <div class="row" style="justify-content:space-between;font-size:12px">
                  <span><strong>{{ c.name }}</strong> <span class="badge gray" style="font-size:9px">{{ c.type }}</span></span>
                  <span class="muted">{{ c.missing }}/{{ c.total }} missing · {{ c.unique }} unique</span>
                </div>
                <div style="height:5px;border-radius:99px;background:var(--bg-soft);margin-top:4px;overflow:hidden">
                  <div [style.width.%]="missingPct(c)" [style.background]="missingPct(c) > 20 ? 'var(--red)' : missingPct(c) > 5 ? 'var(--yellow)' : 'var(--green)'" style="height:100%"></div>
                </div>
              </div>
            }
          </div>
        </div>

        <div class="card" style="margin-bottom:16px">
          <strong>Column statistics</strong>
          <div style="overflow:auto;margin-top:10px;max-height:300px">
            <table class="table" style="font-size:12px">
              <tr><th>Column</th><th>Type</th><th>Min</th><th>Max</th><th>Mean</th><th>Missing</th></tr>
              @for (c of result()!.columns; track c.index) {
                <tr>
                  <td>{{ c.name }}</td><td><span class="badge gray">{{ c.type }}</span></td>
                  <td>{{ c.min ?? '–' }}</td><td>{{ c.max ?? '–' }}</td><td>{{ c.mean ?? '–' }}</td>
                  <td [style.color]="c.missing ? 'var(--yellow)' : 'var(--green)'">{{ c.missing }}</td>
                </tr>
              }
            </table>
          </div>
        </div>

        <div class="card">
          <div class="row" style="justify-content:space-between;margin-bottom:10px">
            <strong>Preview (first 15 rows{{ result()!.headers.length > 50 ? ', first 50 of ' + result()!.headers.length + ' columns' : '' }})</strong>
            <div class="row" style="gap:8px">
              <button class="btn btn-sm" (click)="exportCsv()"><app-icon name="download" [size]="13" /> Clean CSV</button>
              @if (sourceId) { <button class="btn btn-sm" (click)="downloadCleaned()"><app-icon name="download" [size]="13" /> Recovered file</button> }
              <button class="btn btn-sm" (click)="exportPdf()"><app-icon name="file-text" [size]="13" /> PDF</button>
            </div>
          </div>
          <div style="overflow:auto;max-height:340px">
            <table class="table" style="font-size:11px">
              <tr>@for (h of result()!.headers.slice(0, 50); track h) { <th>{{ h }}</th> }</tr>
              @for (r of result()!.data.slice(0, 15); track $index) {
                <tr>@for (v of r.slice(0, 50); track $index) { <td>{{ v }}</td> }</tr>
              }
            </table>
          </div>
        </div>
      </div>
    </div>
  }
  `,
  styles: [`
    @media (max-width: 1100px) { .resp2 { grid-template-columns: 1fr !important; } }
  `],
})
export class CsvAnalyzerComponent implements OnInit, OnDestroy {
  dragging = signal(false);
  loading = signal(false);
  result = signal<Analysis | null>(null);
  sourceId: number | null = null;
  private src = inject(SourceService);
  samples = [
    { label: 'Sales', file: 'samples/sales.csv' },
    { label: 'Students', file: 'samples/students.csv' },
    { label: 'Bank', file: 'samples/bank.csv' },
  ];

  bx: any = ''; by: any = ''; btype = 'bar'; fcol: any = ''; fval = '';
  private charts = new Map<string, Chart>();

  constructor(private api: ApiService, private http: HttpClient, private toast: ToastService) {
    // when the active source changes to another file, load its stored analysis
    effect(() => {
      const a = this.src.active();
      this.src.activeId();
      if (this.src.loaded()) {
        if (a?.type === 'file') this.loadStored(a.id);
        else { this.result.set(null); this.sourceId = null; this.destroyCharts(); }
      }
    });
  }

  ngOnInit() { this.src.load(); }

  private loadStored(id: number) {
    this.loading.set(true);
    this.http.get<any>(`/api/sources/${id}/analysis`).subscribe({
      next: a => {
        this.loading.set(false);
        this.sourceId = id;
        this.result.set({ ...a, rows: a.rows ?? a.data.length, returnedRows: a.returnedRows ?? a.data.length, truncated: !!a.truncated });
        setTimeout(() => { this.drawAutoCharts(); this.drawCustom(); }, 80);
      },
      error: () => { this.loading.set(false); this.toast.err('Could not load stored analysis'); },
    });
  }

  qualityColor() { const q = this.result()?.quality ?? 0; return q >= 80 ? 'var(--green)' : q >= 50 ? 'var(--yellow)' : 'var(--red)'; }
  catCols() { return this.result()?.columns.filter(c => c.type !== 'number') ?? []; }
  numCols() { return this.result()?.columns.filter(c => c.type === 'number') ?? []; }
  missingPct(c: Col) { return c.total ? Math.round((c.missing / c.total) * 100) : 0; }
  filterValues(): string[] {
    const r = this.result(); if (!r || this.fcol === '') return [];
    const idx = +this.fcol;
    return [...new Set(r.data.map(row => String(row[idx] ?? '')).filter(v => v !== ''))].slice(0, 60);
  }

  onDrop(e: DragEvent) {
    e.preventDefault(); this.dragging.set(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) this.upload(f);
  }
  onFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) this.upload(f);
  }
  loadSample(path: string) {
    this.loading.set(true);
    this.http.get(path, { responseType: 'blob' }).subscribe({
      next: blob => {
        const base = path.split('/').pop()!;
        // sample files are clearly named "sample-…" so the source shows it
        this.upload(new File([blob], 'sample-' + base, { type: 'text/csv' }));
      },
      error: () => { this.loading.set(false); this.toast.err('Could not load sample'); },
    });
  }
  reset() { this.result.set(null); this.destroyCharts(); }

  private upload(file: File) {
    if (file.size > 10 * 1024 * 1024) { this.loading.set(false); this.toast.err('File too large — maximum size is 10 MB'); return; }
    this.loading.set(true);
    // upload creates an active "File" source in the backend
    this.src.upload(file).then(src => {
      this.loading.set(false);
      if (!src) { this.toast.err('Upload failed'); return; }
      const a = (src as any).analysis;
      this.result.set({
        filename: src.filename || src.name, rows: src.rows, returnedRows: a?.data?.length ?? src.rows,
        truncated: !!a?.truncated, headers: a.headers, data: a.data, columns: a.columns,
        quality: src.quality ?? a.quality,
        issues: { missingCells: a.issues?.missingCells ?? 0, duplicateRows: a.issues?.duplicateRows ?? 0, emptyColumns: a.issues?.emptyColumns ?? [] },
      });
      this.sourceId = src.id;
      this.toast.ok(`Source "${src.name}": ${src.rows} rows, quality ${src.quality}/100`);
      const cats = a.columns.filter((c: any) => c.type !== 'number');
      const nums = a.columns.filter((c: any) => c.type === 'number');
      this.bx = cats[0]?.index ?? ''; this.by = nums[0]?.index ?? '';
      this.btype = 'bar'; this.fcol = ''; this.fval = '';
      setTimeout(() => { this.drawAutoCharts(); this.drawCustom(); }, 80);
    }).catch(e => {
      this.loading.set(false);
      this.toast.err(e?.error?.error || 'Upload failed');
    });
  }

  // ---------- data helpers ----------
  private filteredData(): any[][] {
    const r = this.result()!;
    if (this.fcol === '' || this.fval === '') return r.data;
    const idx = +this.fcol;
    return r.data.filter(row => String(row[idx] ?? '') === this.fval);
  }
  private colNums(idx: number): { labels: string[]; vals: number[] } {
    const r = this.result()!;
    return {
      labels: r.data.map((_, i) => String(i + 1)),
      vals: r.data.map(row => { const n = Number(row[idx]); return isNaN(n) ? 0 : n; }),
    };
  }

  // ---------- auto charts ----------
  autoCharts = computed(() => this.buildAutoCharts());
  // For wide files, auto-chart only a sensible subset: top missing-value
  // columns + a few numeric columns. The chart builder below can pick any column.
  pickedCols = computed<Col[]>(() => {
    const cols = this.result()?.columns ?? [];
    if (cols.length <= 12) return cols;
    const byMissing = [...cols].sort((a, b) => b.missing - a.missing).slice(0, 8);
    const nums = cols.filter(c => c.type === 'number').slice(0, 3);
    const set = new Map<number, Col>();
    [...byMissing, ...nums].forEach(c => set.set(c.index, c));
    return [...set.values()].sort((a, b) => a.index - b.index);
  });
  private buildAutoCharts(): any[] {
    const r = this.result(); if (!r) return [];
    const picked = this.pickedCols();
    const cats = picked.filter(c => c.type !== 'number'), nums = picked.filter(c => c.type === 'number');
    const charts: any[] = [];

    // 1. Bar: top categories of first categorical col
    if (cats.length) {
      const ci = cats[0].index;
      const counts = new Map<string, number>();
      r.data.forEach(row => { const k = String(row[ci] ?? '∅'); counts.set(k, (counts.get(k) || 0) + 1); });
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
      charts.push({ id: 'c1', title: `Top values — ${cats[0].name}`, canvasId: 'ac-c1', bar: true, labels: top.map(t => t[0]), vals: top.map(t => t[1]) });
    }
    // 2. Line: first numeric over rows
    if (nums.length) {
      const { labels, vals } = this.colNums(nums[0].index);
      charts.push({ id: 'c2', title: `${nums[0].name} trend`, canvasId: 'ac-c2', labels: labels.slice(0, 200), vals: vals.slice(0, 200), line: true });
    }
    // 3. Area: second numeric (or first) over rows
    const areaNum = nums[1] || nums[0];
    if (areaNum) {
      const { labels, vals } = this.colNums(areaNum.index);
      charts.push({ id: 'c3', title: `${areaNum.name} area`, canvasId: 'ac-c3', labels: labels.slice(0, 200), vals: vals.slice(0, 200), area: true });
    }
    // 4/5. Pie + Donut: low-cardinality categoricals
    const lowCard = cats.filter(c => c.unique > 1 && c.unique <= 8).slice(0, 2);
    lowCard.forEach((c, i) => {
      const counts = new Map<string, number>();
      r.data.forEach(row => { const k = String(row[c.index] ?? '∅'); counts.set(k, (counts.get(k) || 0) + 1); });
      const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      charts.push({ id: `c${4 + i}`, title: `${c.name} share`, canvasId: `ac-c${4 + i}`, labels: entries.map(e => e[0]), vals: entries.map(e => e[1]), pie: i === 0, donut: i === 1 });
    });
    // 6. Scatter: first two numeric
    if (nums.length >= 2) {
      charts.push({ id: 'c6', title: `${nums[0].name} vs ${nums[1].name}`, canvasId: 'ac-c6', scatter: true,
        data: r.data.map(row => ({ x: Number(row[nums[0].index]) || 0, y: Number(row[nums[1].index]) || 0 })).slice(0, 2000) });
    }
    // 7. Histogram: first numeric
    if (nums.length) {
      const vals = r.data.map(row => Number(row[nums[0].index])).filter(n => !isNaN(n));
      if (vals.length) {
        const min = Math.min(...vals), max = Math.max(...vals), bins = 15, w = (max - min) / bins || 1;
        const counts = Array(bins).fill(0);
        vals.forEach(v => counts[Math.min(bins - 1, Math.floor((v - min) / w))]++);
        charts.push({ id: 'c7', title: `${nums[0].name} histogram`, canvasId: 'ac-c7',
          labels: counts.map((_, i) => (min + i * w).toFixed(1)), vals: counts, bar: true });
      }
    }
    // 8. Correlation heatmap (HTML, not canvas)
    if (nums.length >= 2) {
      const m = nums.slice(0, 6);
      const mat = m.map(a => m.map(b => pearson(r.data.map(row => Number(row[a.index])), r.data.map(row => Number(row[b.index])))));
      charts.push({ id: 'c8', title: 'Correlation heatmap', heatCols: m.map(c => c.name),
        heatRows: m.map((c, i) => ({ label: c.name, vals: mat[i].map(v => v == null ? '–' : +v.toFixed(2)) })) });
    }
    return charts;
  }

  drawAutoCharts() {
    this.destroyCharts();
    for (const c of this.autoCharts()) {
      if (!c.canvasId) continue;
      const el = document.getElementById(c.canvasId) as HTMLCanvasElement | null;
      if (!el) continue;
      const cfg: any = { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: c.pie || c.donut, labels: { color: '#8b96b8', boxWidth: 10 } } } };
      let data: any, type = 'bar';
      if (c.scatter) { type = 'scatter'; data = { datasets: [{ data: c.data, backgroundColor: 'rgba(79,124,255,.6)' }] }; }
      else if (c.line || c.area) {
        type = c.area ? 'line' : 'line';
        data = { labels: c.labels, datasets: [{ data: c.vals, borderColor: '#4f7cff', backgroundColor: c.area ? 'rgba(79,124,255,.25)' : 'transparent', fill: !!c.area, tension: .3, pointRadius: 0, borderWidth: 2 }] };
      } else if (c.pie || c.donut) {
        type = c.donut ? 'doughnut' : 'pie';
        data = { labels: c.labels, datasets: [{ data: c.vals, backgroundColor: PALETTE }] };
      } else {
        data = { labels: c.labels, datasets: [{ data: c.vals, backgroundColor: 'rgba(79,124,255,.7)', borderRadius: 5 }] };
      }
      this.charts.set(c.canvasId, new Chart(el, { type: type as any, data, options: cfg }));
    }
  }

  onFilterCol() { this.fval = ''; this.drawCustom(); }

  drawCustom() {
    const el = document.getElementById('custom-chart') as HTMLCanvasElement | null;
    const r = this.result(); if (!el || !r) return;
    const old = this.charts.get('custom-chart');
    if (old) { old.destroy(); this.charts.delete('custom-chart'); }
    const data = this.filteredData();
    if (!data.length) { this.toast.err('No rows match the filter'); return; }

    const xIdx = this.bx === '' ? null : +this.bx;
    const yIdx = this.by === '' ? null : +this.by;
    if (this.btype === 'scatter' && (xIdx === null || yIdx === null)) {
      this.toast.err('Scatter needs both X and Y columns'); return;
    }
    let labels: string[] = [], vals: number[] = [], scatterData: any[] | null = null;

    if (this.btype === 'scatter' && xIdx !== null && yIdx !== null) {
      scatterData = data.map(row => ({ x: Number(row[xIdx]) || 0, y: Number(row[yIdx]) || 0 }));
    } else {
      // aggregate by X when Y is numeric
      const groups = new Map<string, number[]>();
      data.forEach((row, ri) => {
        const k = xIdx === null ? String(ri + 1) : String(row[xIdx] ?? '∅');
        const y = yIdx === null ? 1 : (Number(row[yIdx]) || 0);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push(y);
      });
      const entries = [...groups.entries()].slice(0, 60);
      labels = entries.map(e => e[0]);
      vals = entries.map(e => yIdx === null ? e[1].length : +(e[1].reduce((a, b) => a + b, 0) / e[1].length).toFixed(2));
    }

    const colors = this.btype === 'line' || this.btype === 'area' ? '#4f7cff' : PALETTE;
    const type = (this.btype === 'area' ? 'line' : this.btype === 'donut' ? 'doughnut' : this.btype) as any;
    const chartData: any = scatterData
      ? { datasets: [{ data: scatterData, backgroundColor: 'rgba(79,124,255,.6)' }] }
      : { labels, datasets: [{
          data: vals,
          backgroundColor: Array.isArray(colors) ? colors : (this.btype === 'line' || this.btype === 'area' ? 'rgba(79,124,255,.15)' : colors),
          borderColor: '#4f7cff', fill: this.btype === 'area', tension: .3, borderWidth: 2, pointRadius: 0,
        }] };

    this.charts.set('custom-chart', new Chart(el, {
      type,
      data: chartData,
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: this.btype === 'pie' || this.btype === 'donut', labels: { color: '#8b96b8' } } },
        scales: scatterData || this.btype === 'pie' || this.btype === 'donut' ? undefined : {
          x: { ticks: { color: '#8b96b8', maxTicksLimit: 12 }, grid: { color: 'rgba(128,140,190,.08)' } },
          y: { ticks: { color: '#8b96b8' }, grid: { color: 'rgba(128,140,190,.08)' } },
        },
      },
    }));
  }

  // ---------- exports ----------
  exportPng(canvasId: string, title: string) {
    const el = document.getElementById(canvasId) as HTMLCanvasElement | null;
    if (!el) return;
    const a = document.createElement('a');
    a.download = `${title.replace(/[^\w]+/g, '_')}.png`;
    a.href = el.toDataURL('image/png');
    a.click();
  }
  exportAllPng() {
    const r = this.result(); if (!r) return;
    // download the builder chart + first auto charts that exist
    const ids = ['custom-chart', ...this.autoCharts().map(c => c.canvasId).filter(Boolean)];
    ids.forEach((id, i) => setTimeout(() => this.exportPng(id!, `chart_${i + 1}`), i * 250));
    this.toast.info('Exporting charts as PNG…');
  }
  exportCsv() {
    const r = this.result()!;
    const clean = r.data.filter(row => row.some(c => String(c ?? '').trim() !== ''));
    const esc = (v: any) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = [r.headers.map(esc).join(','), ...clean.map(row => row.map(esc).join(','))].join('\n');
    const a = document.createElement('a');
    a.download = (r.filename || 'data').replace(/\.[^.]+$/, '') + '_cleaned.csv';
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.click(); URL.revokeObjectURL(a.href);
    this.toast.ok(`Exported ${clean.length} cleaned rows`);
  }
  downloadCleaned() {
    if (!this.sourceId) return;
    this.http.get(`/api/sources/${this.sourceId}/cleaned.csv`, { responseType: 'blob' }).subscribe(b => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'recovered_cleaned.csv';
      a.click(); URL.revokeObjectURL(a.href);
      this.toast.ok('Downloaded recovered file');
    });
  }
  exportPdf() {
    this.toast.info('Opening print dialog — choose “Save as PDF” to export.');
    setTimeout(() => window.print(), 300);
  }

  heatFg(v: any) {
    const n = Number(v);
    return !isNaN(n) && Math.abs(n) > 0.5 ? '#fff' : 'var(--text)';
  }
  heatBg(v: any) {
    const n = Number(v);
    if (isNaN(n)) return 'transparent';
    const a = Math.min(Math.abs(n), 1) * 0.55;
    return n >= 0 ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
  }
  private destroyCharts() {
    this.charts.forEach(c => c.destroy());
    this.charts.clear();
  }
  ngOnDestroy() { this.destroyCharts(); }
}

function pearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const pairs = xs.slice(0, n).map((x, i) => [x, ys[i]]).filter(p => !isNaN(p[0]) && !isNaN(p[1]));
  if (pairs.length < 3) return null;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
  const my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
  let num = 0, dx = 0, dy = 0;
  pairs.forEach(([x, y]) => { num += (x - mx) * (y - my); dx += (x - mx) ** 2; dy += (y - my) ** 2; });
  return dx && dy ? +(num / Math.sqrt(dx * dy)).toFixed(3) : null;
}
