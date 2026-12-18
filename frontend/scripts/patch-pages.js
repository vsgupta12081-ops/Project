const fs=require('fs');const P='src/app/pages/';
const patch=(f,subs)=>{let s=fs.readFileSync(P+f,'utf8');for(const[a,b]of subs){if(!s.includes(a))console.log('MISS',f,JSON.stringify(a.slice(0,60)));s=s.replace(a,b)}fs.writeFileSync(P+f,s)};
const IMP="import { IconComponent } from '../../core/icons';";
const SRC="import { SourceService } from '../../core/source.service';\nimport { EmptyStateComponent } from '../../core/empty-state';";
const CL="import { Component, effect, inject, OnInit } from '@angular/core';";

// ---- analytics: close else before styles already done? check template end
let a=fs.readFileSync(P+'analytics/analytics.component.ts','utf8');
if(!a.includes('    </table>\n  </div>\n  }')){ a=a.replace('    </table>\n  </div>\n  `,','    </table>\n  </div>\n  }\n  `,'); fs.writeFileSync(P+'analytics/analytics.component.ts',a); }

// ---- reports
patch('reports/reports.component.ts',[
 ["import { Component, OnInit } from '@angular/core';",CL],
 [IMP,IMP+'\n'+SRC],
 ['imports: [DatePipe, IconComponent],','imports: [DatePipe, IconComponent, EmptyStateComponent],'],
 ['<p class="page-sub">Export incidents, quarantine and audit data as CSV or PDF.</p>','<p class="page-sub">Export reports for the active source only.</p>\n\n  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {'],
]);
let r=fs.readFileSync(P+'reports/reports.component.ts','utf8');
r=r.replace(/\n  \`,\n\}\)/,'\n  }\n  \`,\n})');
fs.writeFileSync(P+'reports/reports.component.ts',r);

// ---- pipelines
let p=fs.readFileSync(P+'pipelines/pipelines.component.ts','utf8');
p=p.replace(IMP,IMP+"\n"+SRC.replace('import { EmptyStateComponent } from \'../../core/empty-state\';','import { EmptyStateComponent } from \'../../core/empty-state\';'));
p=p.replace('imports: [FormsModule, RouterLink, IconComponent, DatePipe, DecimalPipe],','imports: [FormsModule, RouterLink, IconComponent, DatePipe, DecimalPipe, EmptyStateComponent],');
p=p.replace('<p class="page-sub">Create, start and stop data pipelines.</p>','<p class="page-sub">Pipelines for the active data source.</p>');
// wrap content: find the line after the header closing </div> that starts the grid
p=p.replace(/(\n  <\/div>\n)(  <div class="grid)/,'$1\n  @if (!src.active() && src.loaded()) { <app-empty-state /> } @else {\n$2');
p=p.replace(/(\n    \}\n  \}\n  \}\n)(  \`,)/,'$1  }\n$2');
p=p.replace('constructor(private api: ApiService, private toast: ToastService) {}','src = inject(SourceService);\n  constructor(private api: ApiService, private toast: ToastService) { effect(() => { this.src.activeId(); if (this.src.loaded()) this.load(); }); }');
p=p.replace("this.api.get<any[]>('/pipelines')","this.api.get<any[]>('/pipelines' + this.src.q())");
fs.writeFileSync(P+'pipelines/pipelines.component.ts',p);
console.log('done');
