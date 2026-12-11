/**
 * The keyboard shortcuts, in one table. The key handler and the Shortcuts dialog both read it, so
 * they cannot drift apart. Everything here is plain TypeScript with no DOM, so it can be tested.
 */

/** What a shortcut does. UIManager has one case per id. */
export type ShortcutId =
    | 'select-tool'
    | 'draw-tool'
    | 'edit-mode'
    | 'sim-mode'
    | 'start-pause'
    | 'undo'
    | 'redo'
    | 'delete'
    | 'deselect'
    | 'finish-road'
    | 'export'
    | 'import'
    | 'shortcuts'
    | 'map-pan'
    | 'map-zoom';

/** Which mode a shortcut works in. */
export type ShortcutMode = 'edit' | 'sim' | 'any';

/** A key as shown on screen. 'Mod' becomes Ctrl, or Cmd on a Mac. */
export type KeyToken = string;

export interface Shortcut {
    id: ShortcutId;
    /** What the key does, in words, for the dialog. */
    label: string;
    /** Section heading in the dialog. */
    group: 'Tools' | 'Run' | 'Edit' | 'Map file' | 'Map view' | 'Help';
    mode: ShortcutMode;
    /** Normalised key combinations that trigger it (see comboOf). Empty: shown but not handled here. */
    combos: string[];
    /** Ways to press it, for display: each is a list of keys held together. */
    keys: KeyToken[][];
    /** Still works while typing in a box (Escape only). */
    inText?: boolean;
    /** Ignored when a button has focus (a button uses Space and Enter itself). */
    notOnButton?: boolean;
    /** Keeps firing while the key is held down. */
    repeat?: boolean;
    /** The handler calls preventDefault (the browser would otherwise act on the key too). */
    preventDefault?: boolean;
}

export const SHORTCUTS: readonly Shortcut[] = [
    {
        id: 'select-tool',
        label: 'Select tool',
        group: 'Tools',
        mode: 'edit',
        combos: ['v'],
        keys: [['V']],
    },
    {
        id: 'draw-tool',
        label: 'Draw Road tool',
        group: 'Tools',
        mode: 'edit',
        combos: ['d'],
        keys: [['D']],
    },
    {
        id: 'edit-mode',
        label: 'Edit Mode',
        group: 'Tools',
        mode: 'any',
        combos: ['1'],
        keys: [['1']],
    },
    {
        id: 'sim-mode',
        label: 'Simulation Mode',
        group: 'Tools',
        mode: 'any',
        combos: ['2'],
        keys: [['2']],
    },
    {
        id: 'start-pause',
        label: 'Start or pause the run',
        group: 'Run',
        mode: 'sim',
        combos: ['space'],
        keys: [['Space']],
        notOnButton: true,
        preventDefault: true,
    },
    {
        id: 'undo',
        label: 'Undo',
        group: 'Edit',
        mode: 'edit',
        combos: ['mod+z'],
        keys: [['Mod', 'Z']],
        repeat: true,
        preventDefault: true,
    },
    {
        id: 'redo',
        label: 'Redo',
        group: 'Edit',
        mode: 'edit',
        combos: ['mod+shift+z', 'mod+y'],
        keys: [
            ['Mod', 'Shift', 'Z'],
            ['Mod', 'Y'],
        ],
        repeat: true,
        preventDefault: true,
    },
    {
        id: 'delete',
        label: 'Delete the selected node, road or bend point',
        group: 'Edit',
        mode: 'edit',
        combos: ['delete', 'backspace'],
        keys: [['Delete'], ['Backspace']],
        notOnButton: true,
    },
    {
        id: 'deselect',
        label: 'Clear the selection, stop drawing',
        group: 'Edit',
        mode: 'edit',
        combos: ['escape'],
        keys: [['Esc']],
        inText: true,
    },
    {
        id: 'finish-road',
        label: 'Finish the road you are drawing (double-click does too)',
        group: 'Edit',
        mode: 'edit',
        combos: ['enter'],
        keys: [['Enter']],
        notOnButton: true,
    },
    {
        id: 'export',
        label: 'Export the map',
        group: 'Map file',
        mode: 'any',
        combos: ['mod+s'],
        keys: [['Mod', 'S']],
        preventDefault: true,
    },
    {
        id: 'import',
        label: 'Import a map',
        group: 'Map file',
        mode: 'any',
        combos: ['mod+o'],
        keys: [['Mod', 'O']],
        preventDefault: true,
    },
    {
        id: 'map-pan',
        label: 'Move the map (click the map first)',
        group: 'Map view',
        mode: 'any',
        combos: [],
        keys: [['Arrow keys']],
    },
    {
        id: 'map-zoom',
        label: 'Zoom the map (click the map first)',
        group: 'Map view',
        mode: 'any',
        combos: [],
        keys: [['+'], ['-']],
    },
    {
        id: 'shortcuts',
        label: 'Show this list',
        group: 'Help',
        mode: 'any',
        combos: ['?'],
        keys: [['?']],
        preventDefault: true,
    },
];

/** The part of a keyboard event the table needs (a real KeyboardEvent fits). */
export interface KeyEventLike {
    key: string;
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    repeat: boolean;
}

/**
 * Where keyboard focus is: in a box you type in, on a control you pick from (a dropdown or a
 * checkbox, which has no undo of its own), on a button, or anywhere else.
 */
export type FocusKind = 'text' | 'control' | 'button' | 'other';

export interface ShortcutContext {
    mode: 'edit' | 'sim';
    /** A dialog (Help, Shortcuts) is open: leave the keys to it. */
    dialogOpen: boolean;
    focus: FocusKind;
}

/** Works out where focus is from the event's target. */
export function focusKind(target: EventTarget | null): FocusKind {
    if (!(target instanceof Element)) return 'other';
    if (
        target.closest('select, input[type="checkbox"], input[type="radio"], input[type="range"]')
    ) {
        return 'control';
    }
    if (target.closest('input, select, textarea, [contenteditable]')) return 'text';
    if (target.closest('button')) return 'button';
    return 'other';
}

/**
 * The key combination of an event as a lower-case string such as 'd', 'space', 'mod+z' or
 * 'mod+shift+z' (mod is Ctrl or Cmd). Null for a combination no shortcut uses (anything with Alt).
 */
export function comboOf(e: KeyEventLike): string | null {
    if (e.altKey || typeof e.key !== 'string') return null;
    const key = e.code === 'Space' ? 'space' : e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
        if (key === '?') return null;
        return `mod+${e.shiftKey ? 'shift+' : ''}${key}`;
    }
    return key;
}

/**
 * The shortcut this key press triggers, or null to leave the key alone. Nothing fires while a
 * dialog is open, while typing in a box (except Escape), or in the wrong mode. On a dropdown or
 * checkbox only Ctrl/Cmd shortcuts fire: changes there apply at once and have no undo of their
 * own, while single keys pick an option. Space, Delete and Backspace are left to a focused button.
 */
export function resolveShortcut(
    e: KeyEventLike,
    ctx: ShortcutContext,
    table: readonly Shortcut[] = SHORTCUTS
): Shortcut | null {
    if (ctx.dialogOpen) return null;
    const combo = comboOf(e);
    if (combo === null) return null;
    const hit = table.find((s) => s.combos.includes(combo));
    if (!hit) return null;
    if (hit.mode !== 'any' && hit.mode !== ctx.mode) return null;
    if (e.repeat && !hit.repeat) return null;
    if (ctx.focus === 'text' && !hit.inText) return null;
    if (ctx.focus === 'control' && !hit.inText && !combo.startsWith('mod+')) return null;
    if (ctx.focus === 'button' && hit.notOnButton) return null;
    return hit;
}

/** True on Apple platforms, where the shortcut key is Cmd and not Ctrl. */
export function isMacPlatform(nav: { platform?: string; userAgent?: string }): boolean {
    return /mac|iphone|ipad|ipod/i.test(nav.platform || nav.userAgent || '');
}

/** The word on a key: 'Mod' is Ctrl, or Cmd on a Mac. */
export function keyLabel(token: KeyToken, mac: boolean): string {
    return token === 'Mod' ? (mac ? 'Cmd' : 'Ctrl') : token;
}

/** The first way to press a shortcut as text, for tooltips and messages: 'Ctrl+Z'. */
export function shortcutText(id: ShortcutId, mac: boolean): string {
    const entry = SHORTCUTS.find((s) => s.id === id);
    if (!entry) return '';
    return entry.keys[0].map((k) => keyLabel(k, mac)).join('+');
}
