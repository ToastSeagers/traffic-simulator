/**
 * Map Module handles the Leaflet map initialization, events,
 * and translation between geographical coordinates and canvas pixels.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Bounds, LatLng, MapView } from '../sim';
import { pixelsPerMetre } from './ui/roadScale';

// Initial coordinates for Kenilworth area around Murray Road
const INITIAL_LAT = -33.9958;
const INITIAL_LNG = 18.475;
const INITIAL_ZOOM = 16;

const TILE_NOTICE_TEXT =
    'Map tiles could not load. Check your connection. The simulation still works.';
const TILE_ERROR_LIMIT = 3;
const TILE_ERROR_WINDOW_MS = 10000;

export class MapManager {
    map: L.Map;
    tileLayer: L.TileLayer;
    onMapClickCallback: ((lat: number, lng: number) => void) | null;
    onMapChangeCallback: (() => void) | null;

    constructor(containerId: string) {
        // Zoom buttons sit bottom-right (touch users have no scroll wheel).
        this.map = L.map(containerId, {
            zoomControl: true,
        }).setView([INITIAL_LAT, INITIAL_LNG], INITIAL_ZOOM);
        this.map.zoomControl.setPosition('bottomright');

        // OpenStreetMap tiles. Attribution is required by the tile usage policy:
        // https://operations.osmfoundation.org/policies/tiles/
        this.tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(this.map);

        this.setupTileNotice();

        // State callbacks
        this.onMapClickCallback = null;
        this.onMapChangeCallback = null;

        // Listen for map clicks
        this.map.on('click', (e) => {
            if (this.onMapClickCallback) {
                this.onMapClickCallback(e.latlng.lat, e.latlng.lng);
            }
        });

        // Listen for map movement or zoom to trigger canvas redraws
        this.map.on('move', () => {
            if (this.onMapChangeCallback) {
                this.onMapChangeCallback();
            }
        });
        this.map.on('zoom', () => {
            if (this.onMapChangeCallback) {
                this.onMapChangeCallback();
            }
        });
        this.map.on('moveend zoomend', () => {
            if (this.onMapChangeCallback) {
                this.onMapChangeCallback();
            }
        });
    }

    private roadCredit = false;

    /**
     * Adds "Roads (c) OpenStreetMap contributors (ODbL)" to the map credit while the map holds
     * imported roads (OSM-05). The tile credit is always there; this one is about the road data.
     */
    setRoadCredit(on: boolean): void {
        if (on === this.roadCredit) return;
        const text =
            'Roads &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL)';
        if (on) this.map.attributionControl.addAttribution(text);
        else this.map.attributionControl.removeAttribution(text);
        this.roadCredit = on;
    }

    /**
     * Shows a calm notice when map tiles cannot load. Tile errors are debounced:
     * the notice appears after three errors within 10 seconds (or when the browser
     * goes offline), once only, and clears on the next successful tile or when the
     * browser comes back online.
     */
    setupTileNotice(): void {
        const el = document.getElementById('map-notice');
        let errorTimes: number[] = [];
        let shown = false;

        const show = () => {
            if (shown || !el) return;
            shown = true;
            el.textContent = TILE_NOTICE_TEXT;
            el.hidden = false;
        };
        const clear = () => {
            errorTimes = [];
            if (!shown || !el) return;
            shown = false;
            el.hidden = true;
            el.textContent = '';
        };

        this.tileLayer.on('tileerror', () => {
            const now = Date.now();
            errorTimes = errorTimes.filter((t) => now - t < TILE_ERROR_WINDOW_MS);
            errorTimes.push(now);
            if (errorTimes.length >= TILE_ERROR_LIMIT) show();
        });
        this.tileLayer.on('tileload', clear);
        window.addEventListener('offline', show);
        window.addEventListener('online', clear);
    }

    /**
     * Converts Latitude and Longitude to X and Y pixel coordinates on the canvas.
     * @param lat
     * @param lng
     */
    latLngToPixel(lat: number, lng: number): { x: number; y: number } {
        const point = this.map.latLngToContainerPoint([lat, lng]);
        return { x: point.x, y: point.y };
    }

    /** Screen pixels in one ground metre at the middle of the map, at the current zoom. */
    pixelsPerMetre(): number {
        return pixelsPerMetre(this.map.getCenter().lat, this.map.getZoom());
    }

    /**
     * Converts a specific pixel coordinate back to lat/lng.
     * @param x
     * @param y
     */
    pixelToLatLng(x: number, y: number): LatLng {
        const latlng = this.map.containerPointToLatLng([x, y]);
        return { lat: latlng.lat, lng: latlng.lng };
    }

    /**
     * @returns The view the user is looking at now.
     */
    getView(): MapView {
        const c = this.map.getCenter();
        return { lat: c.lat, lng: c.lng, zoom: this.map.getZoom() };
    }

    /**
     * Moves the map to a saved view, or to the given bounds when there is no saved view.
     * Does nothing when neither is available.
     * @param view
     * @param bounds
     * @param animate False jumps straight there (used when the page opens).
     */
    showView(view: MapView | null, bounds: Bounds | null, animate = true): void {
        if (view && !animate) {
            this.map.setView([view.lat, view.lng], view.zoom, { animate: false });
        } else if (view) {
            this.map.flyTo([view.lat, view.lng], view.zoom);
        } else if (bounds) {
            this.map.flyToBounds(
                [
                    [bounds.south, bounds.west],
                    [bounds.north, bounds.east],
                ],
                { padding: [40, 40], maxZoom: 18 }
            );
        }
    }

    /** The area the map shows now, as a box in degrees (the import uses it). */
    getVisibleBounds(): Bounds {
        const b = this.map.getBounds();
        return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
    }

    /** Moves the map to show an area (Leaflet bounds: [[south, west], [north, east]]). */
    fitBounds(bounds: [[number, number], [number, number]]): void {
        this.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
    }

    /** Moves the map to a point, but only when the point is out of sight (or near the edge). */
    panToIfHidden(lat: number, lng: number): void {
        if (!this.map.getBounds().pad(-0.1).contains([lat, lng])) this.map.panTo([lat, lng]);
    }

    /** Tells Leaflet its container changed size. */
    invalidateSize(): void {
        this.map.invalidateSize();
    }

    onMapClick(callback: (lat: number, lng: number) => void): void {
        this.onMapClickCallback = callback;
    }

    onMapChange(callback: () => void): void {
        this.onMapChangeCallback = callback;
    }
}
