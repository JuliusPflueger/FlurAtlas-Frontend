import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom, timeout } from 'rxjs';

import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private readonly http = inject(HttpClient);

  async get<T>(url: string): Promise<T> {
    return firstValueFrom(this.getObservable<T>(url));
  }

  getObservable<T>(url: string): Observable<T> {
    return this.http.get<T>(this.toApiUrl(url));
  }

  async post<T>(url: string, body?: unknown): Promise<T> {
    return firstValueFrom(this.http.post<T>(this.toApiUrl(url), body));
  }

  async put<T>(url: string, body?: unknown, timeoutMs?: number): Promise<T> {
    const request = this.http.put<T>(this.toApiUrl(url), body);
    return firstValueFrom(timeoutMs ? request.pipe(timeout(timeoutMs)) : request);
  }

  async patch<T>(url: string, body?: unknown): Promise<T> {
    return firstValueFrom(this.http.patch<T>(this.toApiUrl(url), body));
  }

  async delete<T>(url: string): Promise<T> {
    return firstValueFrom(this.http.delete<T>(this.toApiUrl(url)));
  }

  async deleteWithBody<T>(url: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.delete<T>(this.toApiUrl(url), { body }));
  }

  private toApiUrl(url: string): string {
    if (/^https?:\/\//i.test(url)) {
      return url;
    }

    return `${environment.apiBaseUrl}/${url.replace(/^\/+/, '')}`;
  }
}
