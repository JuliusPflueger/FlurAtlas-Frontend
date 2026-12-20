import { Component, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { SwUpdate } from '@angular/service-worker';
import { Subscription, distinctUntilChanged } from 'rxjs';
import { AuthUser, AuthResponse } from './core/auth/auth.models';
import { AuthService } from './core/auth/auth.service';
import { ApiService } from './core/http/api.service';
import { TranslationService } from './core/i18n/translation.service';
import { AtlasMapComponent } from './map/atlas-map.component';
import {
  DEFAULT_MAP_CONFIG, DEFAULT_PREFERENCES, LandCollection, LandFeature, LocationResult, MapConfig, Marking,
  MarkingStatus, Preferences, STATUSES, summarize
} from './map/map.models';

type AccountMode = 'login' | 'setup' | 'register' | 'forgot' | 'reset' | 'verify' | 'resend' | 'profile' | 'password' | 'deleteAccount';
interface AuthConfiguration { registrationEnabled: boolean; setupAvailable: boolean; emailVerificationRequired: boolean; mailEnabled: boolean; }

@Component({ selector: 'app-root', templateUrl: './app.component.html', styleUrls: ['./app.component.scss'] })
export class AppComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly updates = inject(SwUpdate);
  readonly translations = inject(TranslationService);
  private readonly subscriptions = new Subscription();
  private preferenceTimer?: ReturnType<typeof setTimeout>;
  private session = 0;
  private sessionReady = Promise.resolve();
  private movement = 0;
  private localMapChanges = false;
  private pendingStatus?: MarkingStatus;
  private emailToken = '';

  @ViewChild(AtlasMapComponent) map?: AtlasMapComponent;
  @ViewChild('accountDialog') accountDialog?: { nativeElement: HTMLDialogElement };
  @ViewChild('deleteDialog') deleteDialog?: { nativeElement: HTMLDialogElement };

  user: AuthUser | null = null;
  preferences = this.readPreferences();
  config: MapConfig = DEFAULT_MAP_CONFIG;
  years: number[] = [];
  markings: Marking[] = [];
  selected?: LandFeature;
  choices: LandFeature[] = [];
  note = '';
  busy = false;
  accountBusy = false;
  accountMode: AccountMode = 'login';
  accountError = '';
  accountInfo = '';
  username = '';
  email = '';
  setupToken = '';
  authConfiguration: AuthConfiguration = { registrationEnabled: false, setupAvailable: false, emailVerificationRequired: false, mailEnabled: false };
  password = '';
  newPassword = '';
  sidebar = false;
  layers = false;
  feedback = '';
  mapNotice = '';
  mapTilesLoading = false;
  searchOpen = false;
  searchBusy = false;
  searchDone = false;
  searchMode: 'location' | 'parcel' = 'location';
  query = '';
  municipality = '';
  locations: LocationResult[] = [];
  parcels: LandFeature[] = [];
  filter = '';
  filterStatus: MarkingStatus | '' = '';
  canUpdate = false;
  readonly statuses = STATUSES;
  readonly bases = ['AERIAL', 'SATELLITE', 'STREET'] as const;

  ngOnInit(): void {
    this.subscriptions.add(this.auth.user$.pipe(distinctUntilChanged((a, b) => a?.id === b?.id))
      .subscribe(user => this.sessionReady = this.onSession(user)));
    const mode = location.pathname === '/verify-email' ? 'verify' : location.pathname === '/reset-password' ? 'reset' : undefined;
    const token = new URLSearchParams(location.search).get('token');
    if (mode && token) {
      this.emailToken = token;
      history.replaceState(history.state, '', '/');
      setTimeout(() => this.openAccount(mode));
    }
    if (this.updates.isEnabled) {
      this.subscriptions.add(this.updates.versionUpdates.subscribe(event => {
        if (event.type === 'VERSION_READY') this.canUpdate = true;
      }));
      this.subscriptions.add(this.updates.unrecoverable.subscribe(() => this.canUpdate = true));
    }
    void this.auth.restore();
    void this.api.get<AuthConfiguration>('auth/config').then(config => this.authConfiguration = config).catch(() => {});
    void this.api.get<MapConfig>('map-config').then(config => this.config = config).catch(() => {});
    void this.api.get<number[]>('agricultural-fields/years').then(years => {
      this.years = years;
      this.preferences = { ...this.preferences,
        year: this.preferences.year !== null && years.includes(this.preferences.year) ? this.preferences.year : years[0] ?? null };
    }).catch(() => this.feedback = 'geoError');
  }

  private async onSession(user: AuthUser | null): Promise<void> {
    const previous = this.user;
    this.user = user;
    this.markings = [];
    this.note = '';
    clearTimeout(this.preferenceTimer);
    const session = ++this.session;
    if (!user) {
      if (previous) {
        this.preferences = this.readPreferences();
        this.selected = undefined;
        this.choices = [];
        this.localMapChanges = false;
        this.map?.locate(this.preferences.longitude, this.preferences.latitude, this.preferences.zoom);
      }
      return;
    }
    if (matchMedia('(min-width: 1000px)').matches) this.sidebar = true;
    const movement = this.movement;
    try {
      const [markings, remote] = await Promise.all([
        this.api.get<Marking[]>('markings'), this.api.get<Preferences | null>('preferences')
      ]);
      if (session !== this.session) return;
      this.markings = markings;
      this.note = this.currentMarking?.note ?? '';
      if (remote && !this.localMapChanges && !this.selected && movement === this.movement) {
        this.preferences = remote;
        const start = this.savedStart(remote);
        this.map?.locate(start.longitude, start.latitude, start.zoom);
      }
    } catch {
      if (session === this.session) this.feedback = 'markingsError';
    }
  }

  get currentMarking(): Marking | undefined { return this.markings.find(m => m.feature.id === this.selected?.id); }

  get filteredMarkings(): Marking[] {
    const term = this.filter.trim().toLocaleLowerCase(this.translations.language);
    return this.markings.filter(marking => {
      const p = marking.feature.properties;
      return (!this.filterStatus || marking.status === this.filterStatus)
        && [p.parcelNumber, p.sourceFeatureId, p.cadastralDistrict, p.municipality, marking.note]
          .some(value => value?.toLocaleLowerCase(this.translations.language).includes(term));
    });
  }

  get statistics() { return summarize(this.markings); }

  get locationCoordinate(): string {
    return `${Math.abs(this.preferences.latitude).toFixed(4)}° ${this.preferences.latitude < 0 ? 'S' : 'N'} · ${Math.abs(this.preferences.longitude).toFixed(4)}° ${this.preferences.longitude < 0 ? 'W' : 'E'}`;
  }

  title(feature: LandFeature): string {
    const p = feature.properties;
    const name = p.featureType === 'CADASTRAL_PARCEL' ? p.parcelNumber ?? p.sourceFeatureId : p.sourceFeatureId;
    return `${this.translations.translate(p.featureType)} ${name}`;
  }

  hectares(area: number): string {
    return new Intl.NumberFormat(this.translations.language, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
      .format(area / 10000) + ' ha';
  }

  squareMeters(area: number): string {
    return new Intl.NumberFormat(this.translations.language, { maximumFractionDigits: 2 }).format(area) + ' m²';
  }

  pick(features: LandFeature[]): void {
    this.choices = features.length > 1 ? features : [];
    this.select(features.length === 1 ? features[0] : undefined);
    if (features.length) this.searchOpen = false;
  }

  select(feature?: LandFeature, zoom = false): void {
    if (this.busy) return;
    this.selected = feature;
    this.note = this.currentMarking?.note ?? '';
    if (feature) this.choices = [];
    if (feature && zoom) {
      this.localMapChanges = true;
      this.searchOpen = false;
      if (innerWidth < 1000) this.sidebar = false;
      this.map?.fit([feature]);
    }
  }

  viewport(view: Pick<Preferences, 'longitude' | 'latitude' | 'zoom'>): void {
    if (Math.abs(view.longitude - this.preferences.longitude) < 1e-8
        && Math.abs(view.latitude - this.preferences.latitude) < 1e-8
        && Math.abs(view.zoom - this.preferences.zoom) < 1e-8) return;
    this.movement++;
    this.updatePreferences(view);
  }

  updatePreferences(patch: Partial<Preferences>): void {
    this.preferences = { ...this.preferences, ...patch };
    this.localMapChanges = true;
    if (!this.user) {
      try { localStorage.setItem('fluratlas.map', JSON.stringify(this.preferences)); } catch {}
    }
    clearTimeout(this.preferenceTimer);
    if (this.user) {
      const preferences = this.preferences;
      this.preferenceTimer = setTimeout(() => {
        void this.api.put('preferences', preferences).catch(() => this.feedback = 'preferencesError');
      }, 700);
    }
  }

  saveStartHere(): void {
    this.updatePreferences({ startLongitude: this.preferences.longitude,
      startLatitude: this.preferences.latitude, startZoom: this.preferences.zoom });
    this.feedback = 'startSaved';
  }

  private savedStart(preferences: Preferences): Pick<Preferences, 'longitude' | 'latitude' | 'zoom'> {
    if (typeof preferences.startLongitude === 'number' && Math.abs(preferences.startLongitude) <= 180
        && typeof preferences.startLatitude === 'number' && Math.abs(preferences.startLatitude) <= 85.05
        && typeof preferences.startZoom === 'number' && preferences.startZoom >= 2 && preferences.startZoom <= 21) {
      return { longitude: preferences.startLongitude, latitude: preferences.startLatitude, zoom: preferences.startZoom };
    }
    return { longitude: preferences.longitude, latitude: preferences.latitude, zoom: preferences.zoom };
  }

  private readPreferences(): Preferences {
    try {
      const value = JSON.parse(localStorage.getItem('fluratlas.map') ?? 'null') as Partial<Preferences> | null;
      if (value && typeof value.longitude === 'number' && Math.abs(value.longitude) <= 180
          && typeof value.latitude === 'number' && Math.abs(value.latitude) <= 85.05
          && typeof value.zoom === 'number' && value.zoom >= 2 && value.zoom <= 21) {
        const preferences = { ...DEFAULT_PREFERENCES, ...value };
        return { ...preferences, ...this.savedStart(preferences) };
      }
    } catch {}
    return { ...DEFAULT_PREFERENCES };
  }

  async search(): Promise<void> {
    if (this.searchBusy || !this.query.trim()) return;
    this.searchBusy = true;
    this.searchOpen = true;
    this.searchDone = false;
    this.locations = [];
    this.parcels = [];
    this.feedback = '';
    try {
      if (this.searchMode === 'location') {
        this.locations = await this.api.get<LocationResult[]>(`search?query=${encodeURIComponent(this.query.trim())}`);
      } else {
        const path = `parcels/search?municipality=${encodeURIComponent(this.municipality.trim())}&number=${encodeURIComponent(this.query.trim())}`;
        this.parcels = (await this.api.get<LandCollection>(path)).features;
      }
    } catch (error) {
      this.feedback = error instanceof HttpErrorResponse && error.status === 503 ? 'searchNotConfigured'
        : error instanceof HttpErrorResponse && error.status === 429 ? 'rateError' : 'searchError';
    } finally {
      this.searchBusy = false;
      this.searchDone = true;
    }
  }

  fitAll(): void { this.map?.fit(this.markings.map(marking => marking.feature)); }

  toggleSidebar(): void {
    this.sidebar = !this.sidebar;
    if (this.sidebar && innerWidth < 1000) this.select();
  }

  locationSelected(result: LocationResult): void {
    this.searchOpen = false;
    this.map?.locate(result.longitude, result.latitude, 16);
  }

  async save(status: MarkingStatus): Promise<void> {
    if (!this.selected || this.busy) return;
    if (!this.user) {
      this.pendingStatus = status;
      this.openAccount('login');
      return;
    }
    const session = this.session;
    const previous = this.currentMarking;
    const snapshot = this.markings;
    const feature = this.selected;
    const draft: Marking = { feature, status, note: this.note, version: previous?.version ?? 0,
      id: previous?.id ?? -1, createdAt: previous?.createdAt ?? '', updatedAt: '' };
    this.markings = [draft, ...snapshot.filter(m => m.feature.id !== feature.id)];
    this.busy = true;
    try {
      const saved = previous
        ? await this.api.patch<Marking>(`markings/${previous.id}`, { status, note: draft.note, version: previous.version })
        : await this.api.post<Marking>('markings', { featureType: feature.properties.featureType,
          sourceFeatureId: feature.properties.sourceFeatureId, referenceYear: feature.properties.referenceYear, status, note: draft.note });
      if (session !== this.session) return;
      this.markings = this.markings.map(m => m.feature.id === feature.id ? saved : m);
      this.feedback = 'saved';
    } catch (error) {
      if (session !== this.session) return;
      this.markings = snapshot;
      this.feedback = error instanceof HttpErrorResponse && error.status === 409 ? 'conflict' : 'saveError';
      if (this.feedback === 'conflict' && this.user) {
        const latest = await this.api.get<Marking[]>('markings').catch(() => snapshot);
        if (session === this.session) this.markings = latest;
      }
    } finally {
      this.busy = false;
    }
  }

  requestRemove(): void {
    if (this.currentMarking?.note.trim()) this.deleteDialog?.nativeElement.showModal();
    else void this.remove();
  }

  async remove(): Promise<void> {
    this.deleteDialog?.nativeElement.close();
    const previous = this.currentMarking;
    if (!previous || this.busy) return;
    this.busy = true;
    const session = this.session;
    const snapshot = this.markings;
    this.markings = snapshot.filter(m => m.id !== previous.id);
    try {
      await this.api.delete(`markings/${previous.id}?version=${previous.version}`);
      if (session === this.session) {
        this.note = '';
        this.feedback = 'removed';
      }
    } catch {
      if (session === this.session) {
        this.markings = snapshot;
        this.feedback = 'saveError';
      }
    } finally {
      this.busy = false;
    }
  }

  openAccount(mode: AccountMode): void {
    this.accountMode = mode;
    this.accountError = '';
    this.accountInfo = '';
    this.password = '';
    this.newPassword = '';
    this.setupToken = '';
    const dialog = this.accountDialog?.nativeElement;
    if (dialog && !dialog.open) dialog.showModal();
  }

  async submitAccount(): Promise<void> {
    if (this.accountBusy) return;
    this.accountBusy = true;
    this.accountInfo = '';
    this.accountError = '';
    try {
      switch (this.accountMode) {
        case 'login': {
          await this.auth.login(this.username, this.password);
          await this.sessionReady;
          this.accountDialog?.nativeElement.close();
          const pending = this.pendingStatus;
          this.pendingStatus = undefined;
          if (pending) await this.save(pending);
          break;
        }
        case 'setup': {
          this.auth.accept(await this.api.post<AuthResponse>('auth/setup', {
            username: this.username, email: this.email, password: this.password, setupToken: this.setupToken
          }));
          this.authConfiguration = { ...this.authConfiguration, setupAvailable: false };
          this.setupToken = '';
          await this.sessionReady;
          this.accountDialog?.nativeElement.close();
          const pending = this.pendingStatus;
          this.pendingStatus = undefined;
          if (pending) await this.save(pending);
          break;
        }
        case 'register':
          await this.api.post('auth/register', { username: this.username, email: this.email, password: this.password });
          this.accountInfo = this.authConfiguration.emailVerificationRequired ? 'verifySent' : 'registrationDone';
          break;
        case 'forgot':
          await this.api.post('auth/forgot-password', { email: this.email });
          this.accountInfo = 'recoverSent';
          break;
        case 'resend':
          await this.api.post('auth/resend-verification', { email: this.email });
          this.accountInfo = 'verifySent';
          break;
        case 'verify':
          await this.api.post('auth/verify-email', { token: this.emailToken });
          this.emailToken = '';
          this.openAccount('login');
          this.accountInfo = 'verified';
          break;
        case 'reset':
          await this.api.post('auth/reset-password', { token: this.emailToken, newPassword: this.newPassword });
          this.emailToken = '';
          this.openAccount('login');
          this.accountInfo = 'passwordSaved';
          break;
        case 'password':
          this.auth.accept(await this.api.post<AuthResponse>('account/password', {
            currentPassword: this.password, newPassword: this.newPassword
          }));
          this.openAccount('profile');
          this.accountInfo = 'passwordSaved';
          break;
        case 'deleteAccount':
          await this.api.deleteWithBody('account', { password: this.password });
          this.auth.clear();
          this.accountDialog?.nativeElement.close();
          this.feedback = 'accountDeleted';
          break;
        case 'profile': break;
      }
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.accountError = status === 429 ? 'rateError'
        : status === 409 ? 'accountConflict'
        : status === 403 && this.accountMode === 'login' ? 'verifyRequired'
        : status === 401 ? 'loginError'
        : status === 400 ? 'formError' : 'accountError';
    } finally {
      this.password = '';
      this.newPassword = '';
      this.setupToken = '';
      this.accountBusy = false;
    }
  }

  async logout(): Promise<void> {
    this.accountDialog?.nativeElement.close();
    try { await this.auth.logout(); } catch { this.feedback = 'logoutError'; }
  }

  async fullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { this.feedback = 'fullscreenError'; }
  }

  reload(): void { location.reload(); }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    clearTimeout(this.preferenceTimer);
  }
}
