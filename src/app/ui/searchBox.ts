import { byId } from '../dom';
import type { MapManager } from '../map';
import { PlaceSearch, SearchFailedError, SearchUnavailableError, wireSubmitOnly } from '../search';
import type { PlaceResult } from '../search';

/**
 * The "Search for a place" box above the map. It searches only when the form is submitted (Enter
 * or the Search button), never as you type, and moves the map when you pick a result. The rules
 * for the requests live in ../search.ts.
 */
export class SearchBox {
    private readonly form = byId<HTMLFormElement>('place-search');
    private readonly input = byId<HTMLInputElement>('place-search-input');
    private readonly button = byId<HTMLButtonElement>('place-search-button');
    private readonly status = byId('place-search-status');
    private readonly list = byId('place-search-results');
    private readonly search = new PlaceSearch();
    /** Stops an older, slower search from overwriting a newer one's list. */
    private latest = 0;

    constructor(private readonly mapManager: MapManager) {
        wireSubmitOnly(this.form, this.input, (query) => void this.run(query));
        // Escape here closes the list first. It must not also clear the map selection.
        this.input.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            this.clearResults();
            this.showStatus('');
        });
    }

    private async run(query: string): Promise<void> {
        if (query.trim() === '') return;
        const id = ++this.latest;
        this.clearResults();
        this.button.disabled = true;
        this.showStatus('Searching...');
        try {
            const results = await this.search.search(query);
            if (id !== this.latest) return;
            this.showResults(results);
        } catch (error) {
            if (id !== this.latest) return;
            if (error instanceof SearchUnavailableError || error instanceof SearchFailedError) {
                this.showStatus(error.message, true);
            } else {
                this.showStatus('Search did not work. Try again.', true);
            }
        } finally {
            if (id === this.latest) this.button.disabled = false;
        }
    }

    private showResults(results: PlaceResult[]): void {
        if (results.length === 0) {
            this.showStatus('No places found. Try a suburb or town name.');
            return;
        }
        this.showStatus('');
        for (const place of results) {
            const item = document.createElement('li');
            const pick = document.createElement('button');
            pick.type = 'button';
            pick.textContent = place.name;
            pick.addEventListener('click', () => {
                this.mapManager.fitBounds(place.bounds);
                this.clearResults();
            });
            item.append(pick);
            this.list.append(item);
        }
        this.list.hidden = false;
    }

    private clearResults(): void {
        this.list.replaceChildren();
        this.list.hidden = true;
    }

    private showStatus(text: string, warning = false): void {
        this.status.textContent = text;
        this.status.className = warning ? 'place-search-status warning' : 'place-search-status';
        this.status.hidden = text === '';
    }
}
