import { Component } from '@angular/core';
import { ToastService } from './toast.service';

@Component({
  selector: 'app-toast',
  standalone: true,
  template: `
    <div class="toast-wrap">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" [class]="'toast ' + t.kind" (click)="toast.dismiss(t.id)">
          <span>{{ t.text }}</span>
        </div>
      }
    </div>`,
})
export class ToastComponent {
  constructor(public toast: ToastService) {}
}
