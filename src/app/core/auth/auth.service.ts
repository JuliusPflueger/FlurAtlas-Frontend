import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject } from 'rxjs';
import { ApiService } from '../http/api.service';
import { AuthResponse, AuthUser } from './auth.models';
import { TokenStorageService } from './token-storage.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly tokens = inject(TokenStorageService);
  private readonly api = inject(ApiService);
  private readonly userSubject = new BehaviorSubject<AuthUser | null>(null);
  readonly user$ = this.userSubject.asObservable();

  async restore(): Promise<void> {
    if (!this.tokens.getRefreshToken()) return;
    try {
      this.userSubject.next(await this.api.get<AuthUser>('account'));
    } catch (error) {
      this.clearIfUnauthorized(error);
    }
  }

  async login(username: string, password: string): Promise<void> {
    this.accept(await this.api.post<AuthResponse>('auth/login', { username, password }));
  }

  accept(response: AuthResponse): void {
    this.tokens.saveAuthResponse(response);
    this.userSubject.next(response.user);
  }

  async refresh(): Promise<string | null> {
    const refreshToken = this.tokens.getRefreshToken();
    if (!refreshToken) return null;
    try {
      const response = await this.api.post<AuthResponse>('auth/refresh', { refreshToken });
      if (this.tokens.getRefreshToken() !== refreshToken) return null;
      this.accept(response);
      return response.accessToken;
    } catch (error) {
      this.clearIfUnauthorized(error);
      throw error;
    }
  }

  async logout(): Promise<void> {
    const refreshToken = this.tokens.getRefreshToken();
    this.clear();
    if (refreshToken) await this.api.post('auth/logout', { refreshToken });
  }

  clear(): void {
    this.tokens.clear();
    this.userSubject.next(null);
  }

  private clearIfUnauthorized(error: unknown): void {
    if (error instanceof HttpErrorResponse && [401, 403].includes(error.status)) this.clear();
  }
}
