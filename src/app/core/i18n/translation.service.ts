import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { DE, EN } from './messages';

export type AppLanguage = 'de' | 'en';
const STORAGE_KEY = 'fluratlas.language';
const TRANSLATIONS = { de: DE, en: EN };

@Injectable({ providedIn: 'root' })
export class TranslationService {
  readonly languages = [{ code: 'de', label: 'Deutsch' }, { code: 'en', label: 'English' }] as const;
  private readonly languageSubject = new BehaviorSubject<AppLanguage>(this.initialLanguage());
  readonly language$ = this.languageSubject.asObservable();

  constructor() { document.documentElement.lang = this.language; }

  get language(): AppLanguage { return this.languageSubject.value; }

  setLanguage(language: unknown): void {
    if (language !== 'de' && language !== 'en') return;
    this.languageSubject.next(language);
    document.documentElement.lang = language;
    try { localStorage.setItem(STORAGE_KEY, language); } catch {}
  }

  translate(key: string, values?: Record<string, string | number>): string {
    const translation = TRANSLATIONS[this.language][key] ?? EN[key] ?? key;
    return values
      ? translation.replace(/\{(\w+)}/g, (placeholder, name) => values[name] === undefined ? placeholder : String(values[name]))
      : translation;
  }

  private initialLanguage(): AppLanguage {
    try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'de'; } catch { return 'de'; }
  }
}
