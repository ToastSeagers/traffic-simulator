import { byId } from '../dom';
import { saveMapName, savedMapName } from '../export/context';

/** The "Map name for downloads and reports" field in the panel (EXP-05). Remembers what is typed. */
export class MapNameField {
    constructor() {
        const input = byId<HTMLInputElement>('export-map-name');
        input.value = savedMapName();
        input.addEventListener('input', () => saveMapName(input.value));
    }
}
