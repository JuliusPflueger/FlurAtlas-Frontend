import { ChangeDetectorRef, OnDestroy, Pipe, PipeTransform } from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslationService } from './translation.service';

@Pipe({ name: 'translate', pure: false })
export class TranslatePipe implements PipeTransform, OnDestroy {
  private readonly subscription: Subscription;
  constructor(private readonly translations: TranslationService, changes: ChangeDetectorRef) {
    this.subscription = translations.language$.subscribe(() => changes.markForCheck());
  }
  transform(key: string, values?: Record<string, string | number>): string { return this.translations.translate(key, values); }
  ngOnDestroy(): void { this.subscription.unsubscribe(); }
}
