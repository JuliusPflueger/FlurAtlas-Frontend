import { Injectable } from '@angular/core';

import { AuthResponse, AuthUser } from './auth.models';

const ACCESS_TOKEN_KEY = 'fluratlas.accessToken';
const REFRESH_TOKEN_KEY = 'fluratlas.refreshToken';
const USER_KEY = 'fluratlas.user';

@Injectable({
  providedIn: 'root'
})
export class TokenStorageService {
  getAccessToken(): string | null {
    return sessionStorage.getItem(ACCESS_TOKEN_KEY);
  }

  getRefreshToken(): string | null {
    return sessionStorage.getItem(REFRESH_TOKEN_KEY);
  }

  isAccessTokenExpired(clockSkewSeconds = 30): boolean {
    const accessToken = this.getAccessToken();
    if (!accessToken) {
      return true;
    }

    try {
      const payloadPart = accessToken.split('.')[1];
      if (!payloadPart) {
        return true;
      }

      const normalizedPayload = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
      const paddedPayload = normalizedPayload.padEnd(
        normalizedPayload.length + (4 - normalizedPayload.length % 4) % 4,
        '='
      );
      const payload = JSON.parse(atob(paddedPayload)) as { exp?: number };
      return typeof payload.exp !== 'number'
        || payload.exp <= Math.floor(Date.now() / 1000) + clockSkewSeconds;
    } catch {
      return true;
    }
  }

  getUser(): AuthUser | null {
    const rawUser = sessionStorage.getItem(USER_KEY);

    if (!rawUser) {
      return null;
    }

    try {
      return JSON.parse(rawUser) as AuthUser;
    } catch {
      this.clear();
      return null;
    }
  }

  saveAuthResponse(response: AuthResponse): void {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, response.accessToken);
    sessionStorage.setItem(REFRESH_TOKEN_KEY, response.refreshToken);
    sessionStorage.setItem(USER_KEY, JSON.stringify(response.user));
  }

  clear(): void {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }
}
