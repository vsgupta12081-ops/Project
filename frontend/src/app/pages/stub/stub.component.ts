import { Component, Input } from '@angular/core';
import { IconComponent } from '../../core/icons';

@Component({
  selector: 'app-stub',
  standalone: true,
  imports: [IconComponent],
  template: `
  <h1 class="page-title">{{ title || 'Page' }}</h1>
  <p class="page-sub">This module is part of the DataRescue roadmap — coming in a later milestone.</p>
  <div class="card empty">
    <app-icon [name]="icon || 'clock'" />
    <div><strong>{{ title || 'Coming soon' }}</strong></div>
    <div class="muted" style="font-size:13px;margin-top:6px">Milestone builds are adding each module step by step.</div>
  </div>`,
})
export class StubComponent {
  @Input() title = '';
  @Input() icon = '';
}
