import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Observable, catchError, finalize, from, shareReplay, switchMap, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { TokenStorageService } from '../auth/token-storage.service';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private readonly auth = inject(AuthService);
  private readonly tokens = inject(TokenStorageService);
  private refreshRequest$: Observable<string | null> | null = null;

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!/^\/api\/(account|preferences|markings|statistics|labels)(\/|\?|$)/.test(request.url)) {
      return next.handle(request);
    }
    const send = (token: string | null) => next.handle(token
      ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request);
    if (this.tokens.getRefreshToken() && this.tokens.isAccessTokenExpired()) {
      return this.refresh().pipe(switchMap(send));
    }
    const token = this.tokens.getAccessToken();
    return send(token).pipe(catchError(error => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401 || !this.tokens.getRefreshToken()) {
        return throwError(() => error);
      }
      const latest = this.tokens.getAccessToken();
      return latest !== token && !this.tokens.isAccessTokenExpired()
        ? send(latest)
        : this.refresh().pipe(switchMap(send));
    }));
  }

  private refresh(): Observable<string | null> {
    if (!this.refreshRequest$) {
      this.refreshRequest$ = from(this.auth.refresh()).pipe(
        finalize(() => this.refreshRequest$ = null),
        shareReplay(1)
      );
    }
    return this.refreshRequest$;
  }
}
