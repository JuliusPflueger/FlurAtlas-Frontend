import {
  AfterViewInit, Component, ElementRef, EventEmitter, Input, NgZone, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild, inject
} from '@angular/core';
import { Subject, Subscription, catchError, of, switchMap, timer, forkJoin, map } from 'rxjs';
import OlMap from 'ol/Map.js';
import View from 'ol/View.js';
import Feature from 'ol/Feature.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import Geometry from 'ol/geom/Geometry.js';
import Point from 'ol/geom/Point.js';
import TileLayer from 'ol/layer/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import XYZ from 'ol/source/XYZ.js';
import TileWMS from 'ol/source/TileWMS.js';
import { defaults, ScaleLine } from 'ol/control.js';
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { boundingExtent, extend } from 'ol/extent.js';
import { circular } from 'ol/geom/Polygon.js';
import { Circle, Fill, Stroke, Style, Text } from 'ol/style.js';
import { unByKey } from 'ol/Observable.js';
import type { EventsKey } from 'ol/events.js';
import { ApiService } from '../core/http/api.service';
import { LandCollection, LandFeature, MapConfig, Marking, MarkingStatus, Preferences } from './map.models';

const LGL = 'LGL-BW (' + new Date().getFullYear() + ') · <a href="https://www.lgl-bw.de/Produkte/Open-Data/">LGL Baden-Württemberg</a> · <a href="https://www.govdata.de/dl-de/by-2-0">dl-de/by-2.0</a>';
const MLR = 'Datengrundlage: <a href="https://mlr.baden-wuerttemberg.de">MLR</a> (' + new Date().getFullYear()
  + ') · <a href="https://www.govdata.de/dl-de/by-2-0">dl-de/by-2.0</a>';
const BW_EXTENT = boundingExtent([fromLonLat([7.33, 47.46]), fromLonLat([10.67, 49.82])]);
const EMPTY: LandCollection = { type: 'FeatureCollection', features: [], truncated: false };
const AREA_MIN_ZOOM = 16;
const LABEL_MIN_ZOOM = 17;

@Component({
  selector: 'app-atlas-map',
  template: '<div #surface class="map-surface" tabindex="0" [attr.aria-label]="\'map\' | translate"></div>',
  styles: [':host, .map-surface { display: block; width: 100%; height: 100%; min-height: 0; }']
})
export class AtlasMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('surface', { static: true }) private surface!: ElementRef<HTMLDivElement>;
  @Input({ required: true }) preferences!: Preferences;
  @Input() config?: MapConfig;
  @Input() markings: Marking[] = [];
  @Input() selection?: LandFeature;
  @Output() viewportChange = new EventEmitter<Pick<Preferences, 'longitude' | 'latitude' | 'zoom'>>();
  @Output() picked = new EventEmitter<LandFeature[]>();
  @Output() notice = new EventEmitter<string>();
  @Output() tilesLoading = new EventEmitter<boolean>();

  private readonly zone = inject(NgZone);
  private readonly api = inject(ApiService);
  private readonly format = new GeoJSON();
  private readonly parcels = new VectorSource<Feature<Geometry>>({ wrapX: false, attributions: LGL });
  private readonly fields = new VectorSource<Feature<Geometry>>({ wrapX: false, attributions: MLR });
  private readonly labels = new VectorSource<Feature<Geometry>>({ wrapX: false });
  private readonly personal = new VectorSource<Feature<Geometry>>({ wrapX: false, attributions: [LGL, MLR] });
  private readonly selected = new VectorSource<Feature<Geometry>>({ wrapX: false, attributions: LGL });
  private readonly gps = new VectorSource<Feature<Geometry>>({ wrapX: false });
  private readonly input = new Subject<boolean>();
  private readonly styles = new Map<string, Style>();
  private readonly events: EventsKey[] = [];
  private readonly tileEvents: EventsKey[] = [];
  private readonly subscription = new Subscription();
  private view?: View;
  private instance?: OlMap;
  private resize?: ResizeObserver;
  private watch?: number;
  private latestConfig?: MapConfig;
  private drawable = new Map<string, LandFeature>();
  private pendingTiles = 0;
  private loadingVisible = false;
  private loadingTimer?: ReturnType<typeof setTimeout>;

  private readonly satellite = new TileLayer<XYZ>();
  private readonly street = new TileLayer<XYZ>();
  private readonly aerial = new TileLayer<TileWMS>({ extent: BW_EXTENT, minZoom: 10 });
  private readonly parcelLayer = new VectorLayer({ source: this.parcels, style: [
    new Style({ stroke: new Stroke({ color: 'rgba(22,28,20,.78)', width: 3.2 }) }),
    new Style({ fill: new Fill({ color: 'rgba(255,255,255,.025)' }), stroke: new Stroke({ color: '#FFD400', width: 1.8 }) })
  ] });
  private readonly fieldLayer = new VectorLayer({ source: this.fields, style: new Style({
    fill: new Fill({ color: 'rgba(205,255,100,.10)' }),
    stroke: new Stroke({ color: '#c4f26a', width: 2, lineDash: [6, 4] })
  }) });
  private readonly personalLayer = new VectorLayer({ source: this.personal, style: feature => this.markingStyle(feature.get('markingStatus')) });
  private readonly labelLayer = new VectorLayer({ source: this.labels, declutter: true, minZoom: LABEL_MIN_ZOOM,
    style: feature => this.labelStyle(feature.get('label')) });
  private readonly selectionLayer = new VectorLayer({ source: this.selected, style: [
    new Style({ stroke: new Stroke({ color: '#102d20', width: 7 }) }),
    new Style({ fill: new Fill({ color: 'rgba(196,242,106,.17)' }), stroke: new Stroke({ color: '#e5ff83', width: 3.5 }) })
  ] });
  private readonly gpsLayer = new VectorLayer({ source: this.gps, style: new Style({
    fill: new Fill({ color: 'rgba(60,140,255,.18)' }), stroke: new Stroke({ color: '#276dec', width: 2 }),
    image: new Circle({ radius: 7, fill: new Fill({ color: '#276dec' }), stroke: new Stroke({ color: '#fff', width: 2 }) })
  }) });

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.view = new View({
        center: fromLonLat([this.preferences.longitude, this.preferences.latitude]), zoom: this.preferences.zoom,
        minZoom: 2, maxZoom: 21
      });
      this.instance = new OlMap({
        target: this.surface.nativeElement,
        view: this.view,
        interactions: defaultInteractions({ onFocusOnly: false }),
        layers: [this.satellite, this.street, this.aerial, this.fieldLayer, this.parcelLayer,
          this.personalLayer, this.labelLayer, this.selectionLayer, this.gpsLayer],
        controls: defaults({ zoom: false, rotate: false, attributionOptions: { collapsible: false } })
          .extend([new ScaleLine({ units: 'metric' })])
      });
      this.events.push(this.instance.on('movestart', () => this.input.next(false)));
      this.events.push(this.instance.on('moveend', () => {
        const [rawLongitude, latitude] = toLonLat(this.view!.getCenter()!);
        const longitude = ((rawLongitude + 180) % 360 + 360) % 360 - 180;
        this.zone.run(() => this.viewportChange.emit({ longitude, latitude, zoom: this.view!.getZoom()! }));
        this.input.next(true);
      }));
      this.events.push(this.instance.on('singleclick', event => {
        const found = new Map<string, LandFeature>();
        this.instance!.forEachFeatureAtPixel(event.pixel, feature => {
          const key = feature.getId();
          const item = typeof key === 'string' ? this.drawable.get(key) : undefined;
          if (item) found.set(item.id, item);
        }, { hitTolerance: 6, layerFilter: layer => [this.parcelLayer, this.fieldLayer, this.personalLayer].some(item => item === layer) });
        this.zone.run(() => this.picked.emit([...found.values()]));
      }));
      this.resize = new ResizeObserver(() => {
        this.instance?.updateSize();
        this.input.next(true);
      });
      this.resize.observe(this.surface.nativeElement);
      this.subscription.add(this.input.pipe(switchMap(load => load ? timer(220).pipe(switchMap(() => this.fetchViewport())) : of(null)))
        .subscribe(result => {
          if (!result) return;
          this.replace(this.parcels, result.parcels.features);
          this.replace(this.fields, result.fields.features);
          this.drawable = new Map([...result.parcels.features, ...result.fields.features, ...this.markings.map(m => m.feature)]
            .map(feature => [feature.id, feature]));
          this.updateLabels();
          this.message(result.notice);
        }));
      this.syncLayers();
      this.input.next(true);
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.instance) return;
    const previous = changes['preferences']?.previousValue as Preferences | undefined;
    const p = this.preferences;
    this.zone.runOutsideAngular(() => {
      this.syncLayers(changes);
      if (previous && (previous.parcels !== p.parcels || previous.labels !== p.labels
          || previous.fields !== p.fields || previous.year !== p.year)) {
        this.fields.clear();
        this.input.next(true);
      }
    });
  }

  private syncLayers(changes?: SimpleChanges): void {
    if (this.config && this.latestConfig !== this.config) {
      this.latestConfig = this.config;
      const satelliteAttribution = this.config.satellite.startsWith('https://tiles.maps.eox.at/')
        ? '<a href="https://cloudless.eox.at">EOX Sentinel-2 cloudless 2016</a> · Modified Copernicus Sentinel data · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'
        : this.escape(this.config.satelliteAttribution);
      this.satellite.setSource(new XYZ({ url: this.config.satellite, maxZoom: 13, attributions: satelliteAttribution }));
      this.street.setSource(new XYZ({ url: this.config.street, maxZoom: 19,
        attributions: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }));
      this.aerial.setSource(new TileWMS({ url: this.config.dop, wrapX: false,
        params: { LAYERS: 'IMAGES_DOP_20_RGB', FORMAT: 'image/png', TILED: true }, attributions: LGL }));
      this.trackTileLoads(this.satellite.getSource()!);
      this.trackTileLoads(this.street.getSource()!);
      this.trackTileLoads(this.aerial.getSource()!);
    }
    const p = this.preferences;
    this.satellite.setVisible(p.base !== 'STREET');
    this.street.setVisible(p.base === 'STREET');
    this.aerial.setVisible(p.base === 'AERIAL');
    this.aerial.setOpacity(p.opacity);
    this.parcelLayer.setVisible(p.parcels);
    this.fieldLayer.setVisible(p.fields && p.year !== null);
    this.personalLayer.setVisible(p.markings);
    this.labelLayer.setVisible(p.labels);
    if (!changes || changes['markings']) {
      this.personal.clear();
      this.personal.setAttributions([
        ...(this.markings.some(m => m.feature.properties.source === 'lgl-bw-alkis') ? [LGL] : []),
        ...(this.markings.some(m => m.feature.properties.source === 'mlr-bw-fiona') ? [MLR] : [])
      ]);
      const features = this.markings.map(marking => {
        const feature = this.read(marking.feature);
        feature.set('markingStatus', marking.status);
        this.drawable.set(marking.feature.id, marking.feature);
        return feature;
      });
      this.personal.addFeatures(features);
    }
    if (!changes || changes['selection']) {
      this.selected.setAttributions(this.selection?.properties.featureType === 'AGRICULTURAL_FIELD' ? MLR : this.selection ? LGL : undefined);
      this.replace(this.selected, this.selection ? [this.selection] : []);
    }
    if (!p.parcels && !p.labels) this.parcels.clear();
    if (!p.fields) this.fields.clear();
    if (!changes || (changes['preferences']
        && changes['preferences'].previousValue?.labels !== p.labels)) this.updateLabels();
  }

  private fetchViewport() {
    const p = this.preferences;
    const zoom = this.view?.getZoom() ?? 0;
    const extent = this.view!.calculateExtent(this.instance!.getSize());
    const sw = toLonLat(extent.slice(0, 2));
    const ne = toLonLat(extent.slice(2));
    const bounds = [Math.max(7.33, sw[0]), Math.max(47.46, sw[1]), Math.min(10.67, ne[0]), Math.min(49.82, ne[1])];
    const inside = bounds[0] < bounds[2] && bounds[1] < bounds[3];
    if (!inside || zoom < AREA_MIN_ZOOM || bounds[2] - bounds[0] > .15 || bounds[3] - bounds[1] > .15) {
      return of({ parcels: EMPTY, fields: EMPTY, notice: inside && (p.parcels || p.fields || p.labels) ? 'zoomHint' : '' });
    }
    const bbox = bounds.map(value => value.toFixed(5)).join(',');
    const fetch = (path: string, visible: boolean) => visible
      ? this.api.getObservable<LandCollection>(path).pipe(map(data => ({ data, failed: false })),
        catchError(() => of({ data: EMPTY, failed: true })))
      : of({ data: EMPTY, failed: false });
    return forkJoin({
      parcels: fetch(`parcels?bbox=${bbox}`, p.parcels || (p.labels && zoom > LABEL_MIN_ZOOM)),
      fields: fetch(`agricultural-fields?bbox=${bbox}&year=${p.year}`, p.fields && p.year !== null)
    }).pipe(map(({ parcels, fields }) => ({
      parcels: parcels.data, fields: fields.data,
      notice: parcels.failed || fields.failed ? 'geoError'
        : parcels.data.truncated || fields.data.truncated ? 'zoomHint' : ''
    })));
  }

  private read(feature: LandFeature): Feature<Geometry> {
    return this.format.readFeature(feature, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }) as Feature<Geometry>;
  }

  private replace(source: VectorSource<Feature<Geometry>>, entries: LandFeature[]): void {
    source.clear();
    source.addFeatures(entries.map(feature => this.read(feature)));
  }

  private updateLabels(): void {
    this.labels.clear();
    if (!this.preferences.labels) return;
    for (const feature of this.parcels.getFeatures()) {
      const label = feature.get('parcelNumber') as string | null;
      if (label) {
        const copy = feature.clone();
        copy.set('label', label);
        this.labels.addFeature(copy);
      }
    }
  }

  private labelStyle(label: string): Style {
    const key = `label:${label}`;
    const cached = this.styles.get(key);
    if (cached) return cached;
    if (this.styles.size > 2000) this.styles.clear();
    const style = new Style({ text: new Text({ text: label, font: '600 12px system-ui',
      fill: new Fill({ color: '#fff' }), stroke: new Stroke({ color: '#17221b', width: 3.5 }) }) });
    this.styles.set(key, style);
    return style;
  }

  private markingStyle(status: MarkingStatus): Style {
    const cached = this.styles.get(status);
    if (cached) return cached;
    const colors = { OWNED: '#16A34A', LEASED: '#2563EB', INTERESTED: '#F59E0B' };
    const style = new Style({ fill: new Fill({ color: colors[status] + '66' }),
      stroke: new Stroke({ color: colors[status], width: 3 }) });
    this.styles.set(status, style);
    return style;
  }

  zoomBy(delta: number): void {
    this.view?.animate({ zoom: Math.min(21, Math.max(2, (this.view.getZoom() ?? 16) + delta)), duration: 180 });
  }

  orientNorth(): void { this.view?.animate({ rotation: 0, duration: 220 }); }

  locate(longitude: number, latitude: number, zoom = 17): void {
    this.view?.animate({ center: fromLonLat([longitude, latitude]), zoom, duration: 350 });
  }

  fit(features: LandFeature[]): void {
    const extents = features.map(feature => this.read(feature).getGeometry()!.getExtent().slice());
    if (!extents.length) return;
    const extent = extents.reduce((union, next) => extend(union, next));
    this.view?.fit(extent, { padding: [55, 55, 110, 55], maxZoom: 19, duration: 350 });
  }

  gpsToggle(): void {
    if (this.watch !== undefined) {
      navigator.geolocation.clearWatch(this.watch);
      this.watch = undefined;
      this.gps.clear();
      return;
    }
    if (!navigator.geolocation) {
      this.message('gpsError');
      return;
    }
    let centered = false;
    this.watch = navigator.geolocation.watchPosition(({ coords }) => {
      const point = [coords.longitude, coords.latitude];
      const circle = circular(point, coords.accuracy).transform('EPSG:4326', 'EPSG:3857');
      this.gps.clear();
      this.gps.addFeatures([new Feature<Geometry>(circle), new Feature<Geometry>(new Point(fromLonLat(point)))]);
      if (!centered) this.locate(coords.longitude, coords.latitude);
      centered = true;
    }, () => {
      if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch);
      this.watch = undefined;
      this.message('gpsError');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 });
  }

  private escape(text: string): string {
    return text.replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character] ?? character));
  }

  private message(key: string): void { this.zone.run(() => this.notice.emit(key)); }

  private trackTileLoads(source: XYZ | TileWMS): void {
    this.tileEvents.push(source.on('tileloadstart', () => {
      this.pendingTiles++;
      if (this.pendingTiles === 1) {
        this.loadingTimer = setTimeout(() => {
          if (this.pendingTiles > 0 && !this.loadingVisible) {
            this.loadingVisible = true;
            this.zone.run(() => this.tilesLoading.emit(true));
          }
        }, 160);
      }
    }));
    const finished = () => {
      this.pendingTiles = Math.max(0, this.pendingTiles - 1);
      if (this.pendingTiles === 0) {
        if (this.loadingTimer) clearTimeout(this.loadingTimer);
        if (this.loadingVisible) {
          this.loadingVisible = false;
          this.zone.run(() => this.tilesLoading.emit(false));
        }
      }
    };
    this.tileEvents.push(source.on('tileloadend', finished));
    this.tileEvents.push(source.on('tileloaderror', finished));
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    this.subscription.unsubscribe();
    this.input.complete();
    unByKey(this.events);
    unByKey(this.tileEvents);
    if (this.loadingTimer) clearTimeout(this.loadingTimer);
    if (this.watch !== undefined) navigator.geolocation.clearWatch(this.watch);
    this.instance?.setTarget(undefined);
    this.instance?.dispose();
  }
}
