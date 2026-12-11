/**
 * Which kinds of road an import brings in (OSM-07). The panel shows these in everyday words; each
 * one stands for some OpenStreetMap road classes. Only values from HIGHWAY_CLASSES ever reach the
 * query, so nothing the user types can end up in it.
 */
import { HIGHWAY_CLASSES } from './config';
import type { HighwayClass } from './config';

export type RoadKindId = 'main' | 'local' | 'residential' | 'shared' | 'service';

export interface RoadKind {
    id: RoadKindId;
    /** The words on the tick box. */
    label: string;
    /** One short line under it. */
    hint: string;
    classes: readonly HighwayClass[];
    /** Ticked when the panel opens. */
    defaultOn: boolean;
}

export const ROAD_KINDS: readonly RoadKind[] = [
    {
        id: 'main',
        label: 'Main roads',
        hint: 'Highways, freeways and the big roads between suburbs, with their slip roads.',
        classes: [
            'motorway',
            'motorway_link',
            'trunk',
            'trunk_link',
            'primary',
            'primary_link',
            'secondary',
            'secondary_link',
        ],
        defaultOn: true,
    },
    {
        id: 'local',
        label: 'Local through roads',
        hint: 'Roads that collect traffic from the streets around them.',
        classes: ['tertiary', 'tertiary_link', 'unclassified'],
        defaultOn: true,
    },
    {
        id: 'residential',
        label: 'Residential streets',
        hint: 'The ordinary streets between houses.',
        classes: ['residential'],
        defaultOn: true,
    },
    {
        id: 'shared',
        label: 'Slow shared streets',
        hint: 'Streets where people and cars share the space at walking pace.',
        classes: ['living_street'],
        defaultOn: false,
    },
    {
        id: 'service',
        label: 'Service lanes and car parks',
        hint: 'Back lanes and the roads inside parking areas. Adds a lot of small roads.',
        classes: ['service'],
        defaultOn: false,
    },
];

/** The kinds that are ticked when the panel opens. */
export function defaultKinds(): RoadKindId[] {
    return ROAD_KINDS.filter((k) => k.defaultOn).map((k) => k.id);
}

/**
 * The road classes for the ticked kinds, in HIGHWAY_CLASSES order with no repeats. Unknown ids are
 * ignored. An empty result means nothing is ticked.
 */
export function classesForKinds(kinds: readonly string[]): HighwayClass[] {
    const wanted = new Set<HighwayClass>();
    for (const kind of ROAD_KINDS) {
        if (kinds.includes(kind.id)) for (const c of kind.classes) wanted.add(c);
    }
    return HIGHWAY_CLASSES.filter((c) => wanted.has(c));
}

/** What the panel says when no kind is ticked. */
export const NO_KINDS_MESSAGE = 'Tick at least one kind of road.';

/** How speeds are guessed where the map has no speed limit. */
export const AREA_CHOICES = [
    { id: 'urban', label: 'Built-up area (60 km/h)' },
    { id: 'rural', label: 'Open country (100 km/h)' },
] as const;
export type AreaChoice = (typeof AREA_CHOICES)[number]['id'];

export const isAreaChoice = (v: string): v is AreaChoice => AREA_CHOICES.some((a) => a.id === v);
