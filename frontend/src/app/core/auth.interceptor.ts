import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { ToastService } from './toast.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const token = auth.token;
  if (token && req.url.startsWith('/api')) {
    req = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401 && token && req.url.startsWith('/api') && !req.url.includes('/api/auth/')) {
        localStorage.removeItem('dr_token');
        localStorage.removeItem('dr_user');
        auth.user.set(null);
        toast.info('Your session expired. Please log in again.');
        router.navigate(['/login']);
      }
      return throwError(() => err);
    })
  );
};
