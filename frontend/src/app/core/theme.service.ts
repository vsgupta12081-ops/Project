import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  dark = signal(true);
  constructor() {
    const saved = localStorage.getItem('dr_theme');
    this.dark.set(saved ? saved === 'dark' : true);
    this.apply();
  }
  toggle() {
    this.dark.update(d => !d);
    localStorage.setItem('dr_theme', this.dark() ? 'dark' : 'light');
    this.apply();
  }
  private apply() {
    document.documentElement.setAttribute('data-theme', this.dark() ? 'dark' : 'light');
  }
}
