/**
 * Map Module handles the Leaflet map initialization, events,
 * and translation between geographical coordinates and canvas pixels.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Initial coordinates for Kenilworth area around Murray Road
const INITIAL_LAT = -33.9958;
const INITIAL_LNG = 18.4750;
const INITIAL_ZOOM = 16;

const TILE_NOTICE_TEXT = 'Map tiles could not load. Check your connection. The simulation still works.';
const TILE_ERROR_LIMIT = 3;
const TILE_ERROR_WINDOW_MS = 10000;

export class MapManager {
    constructor(containerId) {
        // Zoom buttons sit bottom-right (touch users have no scroll wheel).
        this.map = L.map(containerId, {
            zoomControl: true
        }).setView([INITIAL_LAT, INITIAL_LNG], INITIAL_ZOOM);
        this.map.zoomControl.setPosition('bottomright');

        // OpenStreetMap tiles. Attribution is required by the tile usage policy:
        // https://operations.osmfoundation.org/policies/tiles/
        this.tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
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
    }

    /**
     * Shows a calm notice when map tiles cannot load. Tile errors are debounced:
     * the notice appears after three errors within 10 seconds (or when the browser
     * goes offline), once only, and clears on the next successful tile or when the
     * browser comes back online.
     */
    setupTileNotice() {
        const el = document.getElementById('map-notice');
        let errorTimes = [];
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
            errorTimes = errorTimes.filter(t => now - t < TILE_ERROR_WINDOW_MS);
            errorTimes.push(now);
            if (errorTimes.length >= TILE_ERROR_LIMIT) show();
        });
        this.tileLayer.on('tileload', clear);
        window.addEventListener('offline', show);
        window.addEventListener('online', clear);
    }

    /**
     * Converts Latitude and Longitude to X and Y pixel coordinates on the canvas.
     * @param {number} lat 
     * @param {number} lng 
     * @returns {{x: number, y: number}}
     */
    latLngToPixel(lat, lng) {
        const point = this.map.latLngToContainerPoint([lat, lng]);
        return { x: point.x, y: point.y };
    }

    /**
     * Converts a specific pixel coordinate back to lat/lng.
     * @param {number} x 
     * @param {number} y 
     * @returns {{lat: number, lng: number}}
     */
    pixelToLatLng(x, y) {
        const latlng = this.map.containerPointToLatLng([x, y]);
        return { lat: latlng.lat, lng: latlng.lng };
    }

    /**
     * @returns {{lat: number, lng: number, zoom: number}} The view the user is looking at now.
     */
    getView() {
        const c = this.map.getCenter();
        return { lat: c.lat, lng: c.lng, zoom: this.map.getZoom() };
    }

    /**
     * Moves the map to a saved view, or to the given bounds when there is no saved view.
     * Does nothing when neither is available.
     * @param {{lat: number, lng: number, zoom: number}|null} view
     * @param {{south: number, west: number, north: number, east: number}|null} bounds
     */
    showView(view, bounds) {
        if (view) {
            this.map.flyTo([view.lat, view.lng], view.zoom);
        } else if (bounds) {
            this.map.flyToBounds([[bounds.south, bounds.west], [bounds.north, bounds.east]], { padding: [40, 40], maxZoom: 18 });
        }
    }

    onMapClick(callback) {
        this.onMapClickCallback = callback;
    }

    onMapChange(callback) {
        this.onMapChangeCallback = callback;
    }
}
