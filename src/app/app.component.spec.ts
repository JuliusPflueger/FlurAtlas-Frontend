import { By } from '@angular/platform-browser';
import { AtlasMapComponent } from './map/atlas-map.component';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import DragPan from 'ol/interaction/DragPan.js';
import MapBrowserEvent from 'ol/MapBrowserEvent.js';
import { AppModule } from './app.module';
import { AppComponent } from './app.component';
import { ApiService } from './core/http/api.service';
import { DEFAULT_PREFERENCES, LandFeature, ParcelFieldMatches } from './map/map.models';

const parcel: LandFeature = {
  type: 'Feature', id: 'lgl-bw-alkis:08113000006967000000:null',
  // LGL-BW (2026), dl-de/by-2-0. The backend fixture contains the original GML.
  geometry: { type: 'Polygon', coordinates: [[
    [9.182025228, 48.858484177], [9.182141289, 48.858457996], [9.182162021, 48.858497995],
    [9.182097588, 48.85851258], [9.18210816, 48.858532984], [9.182118732, 48.858553477],
    [9.182129167, 48.858573792], [9.182193737, 48.858559296], [9.18220019, 48.85857197],
    [9.182135894, 48.858586555], [9.182146465, 48.858606959], [9.182157037, 48.858627363],
    [9.182167473, 48.858647857], [9.182178045, 48.858668261], [9.182242614, 48.858653675],
    [9.182249205, 48.858666529], [9.182133279, 48.85869271], [9.182025228, 48.858484177]
  ]] },
  properties: { featureType: 'CADASTRAL_PARCEL', source: 'lgl-bw-alkis', sourceFeatureId: '08113000006967000000',
    referenceYear: null, parcelNumber: '6967', numerator: '6967', denominator: '0',
    cadastralDistrict: 'Kornwestheim', municipality: 'Kornwestheim', areaSquareMeters: 137, areaEstimated: false,
    cropCode: null, cropGroup: null, landUse: null, sourceRetrievedAt: '2026-12-18T00:00:00Z' }
};

describe('FlurAtlas map interface', () => {
  let fixture: ComponentFixture<AppComponent>;
  let api: jasmine.SpyObj<ApiService>;

  beforeEach(async () => {
    localStorage.removeItem('fluratlas.map');
    localStorage.removeItem('fluratlas.parcelMunicipality');
    sessionStorage.clear();
    api = jasmine.createSpyObj<ApiService>('ApiService', ['get', 'getObservable', 'put', 'post', 'patch', 'delete']);
    api.get.and.callFake(<T>(path: string) => path === 'agricultural-fields/years'
      ? Promise.resolve([2025, 2024] as T) : Promise.reject());
    api.getObservable.and.callFake(<T>(path: string) => of((path.startsWith('parcels/') && path.includes('/agricultural-fields?')
      ? { referenceYear: 2025, parcelRetrievedAt: '', matches: [], truncated: false }
      : { type: 'FeatureCollection', features: [parcel], truncated: false }) as T));
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [{ provide: ApiService, useValue: api }]
    }).compileComponents();
    fixture = TestBed.createComponent(AppComponent);
    fixture.componentInstance.preferences = { ...DEFAULT_PREFERENCES, longitude: 9.182137216, latitude: 48.858575353, zoom: 19, base: 'STREET' };
    const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';
    fixture.componentInstance.config = { satellite: pixel, street: pixel, dop: pixel, satelliteAttribution: '' };
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.removeItem('fluratlas.map');
    localStorage.removeItem('fluratlas.parcelMunicipality');
  });

  it('defaults to a complete parcel search and remembers the last municipality', async () => {
    const component = fixture.componentInstance;
    const container = fixture.nativeElement as HTMLElement;
    container.querySelector<HTMLButtonElement>('.search-trigger')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const modes = container.querySelectorAll<HTMLButtonElement>('.search-modes button');
    expect(modes[0].textContent?.trim()).toBe('Flurstücke');
    expect(modes[0].getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.searchbar > input')).toBeNull();
    expect(container.querySelector('.search-fields input[name=municipality]')).not.toBeNull();
    expect(container.querySelector('.search-fields input[name=query]')).not.toBeNull();
    api.get.calls.reset();
    component.query = '12105';
    container.querySelector<HTMLFormElement>('#map-search')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(api.get).not.toHaveBeenCalled();
    expect(container.querySelector('#municipality-error')?.textContent).toContain('Gemeinde oder Gemarkung');
    component.municipality = 'Balg';
    api.get.and.returnValue(Promise.resolve({ type: 'FeatureCollection', features: [parcel], truncated: false }));
    await component.search();
    expect(api.get).toHaveBeenCalledWith('parcels/search?municipality=Balg&number=12105');
    expect(component.parcels).toEqual([parcel]);
    const restored = TestBed.createComponent(AppComponent);
    expect(restored.componentInstance.municipality).toBe('Balg');
    restored.destroy();
  });

  it('keeps location and parcel queries separate when switching search modes', async () => {
    const component = fixture.componentInstance;
    component.query = '1824/2';
    component.municipality = 'Balg';
    component.setSearchMode('location');
    expect(component.query).toBe('');
    component.query = 'Baden-Baden';
    api.get.and.returnValue(Promise.resolve([]));
    await component.search();
    expect(api.get).toHaveBeenCalledWith('search?query=Baden-Baden');
    component.setSearchMode('parcel');
    expect(component.query).toBe('1824/2');
    expect(component.municipality).toBe('Balg');
    component.query = 'not a parcel';
    api.get.calls.reset();
    await component.search();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('shows provider failures inside the search form instead of suggesting invalid input', async () => {
    const component = fixture.componentInstance;
    component.searchOpen = true;
    component.municipality = 'Balg';
    component.query = '12105';
    for (const [status, message] of [[502, 'searchProviderError'], [504, 'searchTimeout']] as const) {
      api.get.and.returnValue(Promise.reject(new HttpErrorResponse({ status })));
      await component.search();
      fixture.detectChanges();
      expect(component.searchFeedback).toBe(message);
      const error = (fixture.nativeElement as HTMLElement).querySelector('#map-search .error');
      expect(error?.textContent?.trim()).toBe(component.translations.translate(message));
      expect(component.parcels).toEqual([]);
    }
  });

  it('accepts verified numeric cadastral district identifiers and rejects out of range values', async () => {
    const component = fixture.componentInstance;
    component.query = '12105';
    api.get.and.returnValue(Promise.resolve({ type: 'FeatureCollection', features: [parcel], truncated: false }));
    for (const id of ['3831', '03831']) {
      component.municipality = id;
      expect(component.validParcelSearchArea).toBeTrue();
      await component.search();
      expect(api.get).toHaveBeenCalledWith(`parcels/search?municipality=${id}&number=12105`);
    }
    for (const id of ['0', '32768', '999999']) {
      component.municipality = id;
      api.get.calls.reset();
      await component.search();
      expect(component.validParcelSearchArea).toBeFalse();
      expect(api.get).not.toHaveBeenCalled();
    }
  });

  it('shows agricultural usage, NC and FAKT independently and hides missing fields', () => {
    const component = fixture.componentInstance;
    const field: LandFeature = { ...parcel, id: 'test-field:2025', properties: { ...parcel.properties,
      featureType: 'AGRICULTURAL_FIELD', parcelNumber: null, referenceYear: 2025,
      landUse: 'Wiesen (einschl. Streuobstwiesen)', cropCode: '451', faktCode: 'TEST-FAKT', faktMeasure: 'Testmaßnahme (Testdaten)' } };
    component.select(field);
    fixture.detectChanges();
    const rows = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.detail .details-grid > div'))
      .map(row => [row.querySelector('dt')?.textContent?.trim(), row.querySelector('dd')?.textContent?.trim()]);
    expect(rows()).toContain(['Gemeldete Nutzung', 'Wiesen (einschl. Streuobstwiesen)']);
    expect(rows()).toContain(['Nutzungscode (NC)', '451']);
    expect(rows()).toContain(['FAKT-Code', 'TEST-FAKT']);
    expect(rows()).toContain(['FAKT-Maßnahme', 'Testmaßnahme (Testdaten)']);
    component.select({ ...field, properties: { ...field.properties, landUse: null, faktCode: null, faktMeasure: undefined } });
    fixture.detectChanges();
    expect(rows()).toContain(['Nutzungscode (NC)', '451']);
    expect(rows().some(([label]) => label === 'FAKT-Code' || label === 'FAKT-Maßnahme' || label === 'Gemeldete Nutzung')).toBeFalse();
  });

  it('shows the cadastral district number next to the name', () => {
    const component = fixture.componentInstance;
    component.select({ ...parcel, properties: { ...parcel.properties, cadastralDistrict: 'Balg', cadastralDistrictNumber: '3831' } });
    fixture.detectChanges();
    const row = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.detail .details-grid > div'))
      .find(element => element.querySelector('dt')?.textContent?.trim() === 'Gemarkung');
    expect(row?.querySelector('dd')?.textContent).toContain('Balg (3831)');
  });

  it('loads parcel field details by year and cancels obsolete selection requests', () => {
    const component = fixture.componentInstance;
    component.years = [2025, 2024];
    component.preferences = { ...component.preferences, year: 2025 };
    const first = new Subject<ParcelFieldMatches>();
    const second = new Subject<ParcelFieldMatches>();
    api.getObservable.and.returnValues(first, second);
    component.select(parcel);
    expect(component.parcelFieldsLoading).toBeTrue();
    component.updatePreferences({ year: 2024 });
    expect(first.observed).toBeFalse();
    const field: LandFeature = { ...parcel, id: 'test-field', properties: { ...parcel.properties,
      featureType: 'AGRICULTURAL_FIELD', referenceYear: 2024, landUse: 'Test meadow', cropCode: '451', faktCode: 'TEST', faktMeasure: 'Test measure' } };
    second.next({ referenceYear: 2024, parcelRetrievedAt: '', truncated: false,
      matches: [{ feature: field, overlapSquareMeters: 68.5, parcelCoveragePercent: 50 }] });
    fixture.detectChanges();
    const section = (fixture.nativeElement as HTMLElement).querySelector('.parcel-fields');
    expect(section?.textContent).toContain('Test meadow');
    expect(section?.textContent).toContain('Test measure');
    expect(section?.textContent).toContain('451');
    expect(component.parcelFields?.referenceYear).toBe(2024);
    component.select(field);
    expect(second.observed).toBeFalse();
    expect(component.parcelFields).toBeUndefined();
  });

  it('shows a lookup failure instead of claiming no agricultural use', () => {
    const component = fixture.componentInstance;
    component.years = [2025];
    api.getObservable.and.returnValue(throwError(() => new HttpErrorResponse({ status: 502 })));
    component.select(parcel);
    fixture.detectChanges();
    expect(component.parcelFields).toBeUndefined();
    expect(component.parcelFieldsError).toBe('parcelFieldsError');
    expect((fixture.nativeElement as HTMLElement).querySelector('.parcel-fields [role=alert]')).not.toBeNull();
  });

  it('starts without a group even when groups exist and saves removing a group', async () => {
    const component = fixture.componentInstance;
    component.labels = [{ id: 13, kind: 'GROUP', name: 'Farm', version: 0 }];
    component.selected = parcel;
    component['editOrganization']();
    expect(component.groupId).toBeNull();
    component.user = { id: 1, username: 'test', email: 'test@example.test' };
    const marking = { id: 7, status: 'OWNED' as const, feature: parcel, note: '', displayName: '',
      groupId: 13, tagIds: [], version: 0, createdAt: '', updatedAt: '' };
    component.markings = [marking];
    component['editOrganization']();
    expect(component.groupId).toBe(13);
    component.groupId = null;
    expect(component.organizationDirty).toBeTrue();
    api.patch.and.resolveTo({ ...marking, groupId: null, version: 1 });
    await component.save('OWNED');
    expect(api.patch).toHaveBeenCalledWith('markings/7', jasmine.objectContaining({ groupId: null, clearGroup: true }));
    expect(component.currentMarking?.groupId).toBeNull();
    expect(component.organizationDirty).toBeFalse();
  });

  it('pans with a touch pointer while focus remains outside the map', () => {
    const atlas = fixture.debugElement.query(By.directive(AtlasMapComponent)).componentInstance as AtlasMapComponent;
    const map = atlas['instance']!;
    const pan = map.getInteractions().getArray().find(item => item instanceof DragPan)!;
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.account-button')!;
    button.focus();
    expect(document.activeElement).toBe(button);
    const before = map.getView().getCenter()!.slice();
    const send = (type: string, clientX: number) => {
      const pointer = new PointerEvent(type === 'pointerdrag' ? 'pointermove' : type, {
        pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1,
        clientX, clientY: 180, cancelable: true
      });
      pan.handleEvent(new MapBrowserEvent(type, map, pointer, type === 'pointerdrag', undefined,
        type === 'pointerup' ? [] : [pointer]));
    };
    send('pointerdown', 120);
    send('pointerdrag', 130);
    send('pointerdrag', 180);
    send('pointerup', 180);
    expect(map.getView().getCenter()).not.toEqual(before);
    expect(document.activeElement).toBe(button);
  });

  it('keeps parsed geometries and labels when only the viewport changes', () => {
    const component = fixture.componentInstance;
    component.markings = [{ id: 1, status: 'OWNED', feature: parcel, note: '', displayName: '', groupId: 1, tagIds: [], version: 0, createdAt: '', updatedAt: '' }];
    fixture.detectChanges();
    const atlas = fixture.debugElement.query(By.directive(AtlasMapComponent)).componentInstance as AtlasMapComponent;
    const read = spyOn<any>(atlas, 'read').and.callThrough();
    const labels = spyOn<any>(atlas, 'updateLabels').and.callThrough();
    component.preferences = { ...component.preferences, longitude: component.preferences.longitude + .001 };
    fixture.detectChanges();
    expect(read).not.toHaveBeenCalled();
    expect(labels).not.toHaveBeenCalled();
    component.selected = parcel;
    fixture.detectChanges();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('switches map layers and restores a guest preference in a new app instance', () => {
    const component = fixture.componentInstance;
    const container = fixture.nativeElement as HTMLElement;
    container.querySelector<HTMLButtonElement>('[aria-label="Kartenebenen"]')!.click();
    fixture.detectChanges();
    const satellite = Array.from(container.querySelectorAll<HTMLButtonElement>('.base-options button'))
      .find(button => button.textContent?.trim() === 'Satellit')!;
    satellite.click();
    fixture.detectChanges();
    expect(satellite.getAttribute('aria-pressed')).toBe('true');
    const restored = TestBed.createComponent(AppComponent);
    expect(restored.componentInstance.preferences.base).toBe('SATELLITE');
    restored.destroy();
    expect(component.preferences.base).toBe('SATELLITE');
  });

  it('selects a rendered OpenLayers parcel from the map surface', async () => {
    const container = fixture.nativeElement as HTMLElement;
    const viewport = container.querySelector<HTMLElement>('.ol-viewport')!;
    await new Promise(resolve => setTimeout(resolve, 450));
    const rect = viewport.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);
    const position = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, bubbles: true };
    viewport.dispatchEvent(new PointerEvent('pointerdown', { ...position, buttons: 1 }));
    viewport.dispatchEvent(new PointerEvent('pointerup', position));
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(fixture.componentInstance.selected?.id).toBe(parcel.id);
  });

  it('renders selected parcel details and opens authentication without clearing the selection', async () => {
    const component = fixture.componentInstance;
    component.pick([parcel]);
    fixture.detectChanges();
    const container = fixture.nativeElement as HTMLElement;
    expect(container.querySelector('.detail h2')?.textContent?.trim()).toBe('6967');
    expect(container.querySelector('.detail')?.textContent).toContain('137 m²');
    container.querySelector<HTMLButtonElement>('[data-status="OWNED"]')?.closest('button')?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(container.querySelector<HTMLDialogElement>('.account-dialog')?.open).toBeTrue();
    expect(component.selected?.id).toBe(parcel.id);
  });

  it('searches and filters private names, groups and tags', () => {
    const component = fixture.componentInstance;
    component.labels = [{ id: 1, kind: 'GROUP', name: 'Beim Hof', version: 0 }, { id: 2, kind: 'TAG', name: 'Streuobstwiese', version: 0 }];
    component.markings = [{ id: 1, feature: parcel, status: 'OWNED', note: '', displayName: 'Apfelgarten', groupId: 1, tagIds: [2], version: 0, createdAt: '', updatedAt: '' }];
    for (const filter of ['apfelgarten', 'hof', 'streuobst']) {
      component.filter = filter;
      expect(component.filteredMarkings.length).toBe(1);
    }
    component.filterTag = 99;
    expect(component.filteredMarkings.length).toBe(0);
    component.filterTag = 2;
    component.filterGroup = 1;
    expect(component.filteredMarkings.length).toBe(1);
    expect(component.title(parcel)).toBe('Apfelgarten');
  });

  it('saves organization and reuses an existing tag without creating a duplicate', async () => {
    const component = fixture.componentInstance;
    component.user = { id: 1, username: 'owner', email: 'owner@example.test' };
    component.labels = [{ id: 1, kind: 'GROUP', name: 'Hof', version: 0 }, { id: 2, kind: 'TAG', name: 'Weide', version: 0 }];
    const saved = { id: 1, feature: parcel, status: 'OWNED' as const, note: '', displayName: 'Obere Weide', groupId: 1, tagIds: [2], version: 0, createdAt: '', updatedAt: '' };
    component.select(parcel);
    component.displayName = saved.displayName;
    component.newTag = 'weide';
    await component.addTag();
    expect(api.post).not.toHaveBeenCalled();
    expect(component.tagIds).toEqual([2]);
    api.post.and.returnValue(Promise.resolve(saved));
    await component.save('OWNED');
    expect(api.post).toHaveBeenCalledWith('markings', jasmine.objectContaining({ displayName: saved.displayName, groupId: 1, tagIds: [2] }));
    component.select();
    component.select(parcel);
    expect(component.displayName).toBe(saved.displayName);
    expect(component.groupId).toBe(1);
    expect(component.tagIds).toEqual([2]);
  });

  it('renders the organization editor and manager within a mobile viewport', () => {
    const component = fixture.componentInstance;
    component.user = { id: 1, username: 'owner', email: 'owner@example.test' };
    component.labels = [{ id: 1, kind: 'GROUP', name: 'Eine lange Gruppenbezeichnung für eine private Fläche', version: 0 }];
    component.select(parcel);
    fixture.detectChanges();
    component.openLabels();
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('.labels-dialog') as HTMLDialogElement;
    expect(dialog.open).toBeTrue();
    expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    dialog.close();
  });

  it('keeps mobile and desktop map panels inside the viewport', () => {
    const component = fixture.componentInstance;
    component.searchOpen = true;
    component.layers = true;
    component.sidebar = true;
    component.mapTilesLoading = true;
    component.pick([parcel]);
    fixture.detectChanges();
    const canvas = fixture.nativeElement.querySelector('.canvas') as HTMLElement;
    const canvasRect = canvas.getBoundingClientRect();
    const selectors = ['.search-results', '.layer-panel', '.detail', '.map-tools', '.sidebar', '.map-loading'];
    for (const selector of selectors) {
      const element = fixture.nativeElement.querySelector(selector) as HTMLElement | null;
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      expect(rect.left).withContext(`${selector} left edge at ${window.innerWidth}px viewport`).toBeGreaterThanOrEqual(-1);
      expect(rect.right).withContext(`${selector} right edge at ${window.innerWidth}px viewport`).toBeLessThanOrEqual(window.innerWidth + 1);
      if (element.closest('.canvas')) {
        expect(rect.top).withContext(`${selector} stays inside map top`).toBeGreaterThanOrEqual(canvasRect.top - 1);
        expect(rect.bottom).withContext(`${selector} stays inside map bottom`).toBeLessThanOrEqual(canvasRect.bottom + 1);
      }
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });
});
