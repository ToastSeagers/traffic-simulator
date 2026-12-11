import { describe, it, expect } from 'vitest';
import {
    comboOf,
    isMacPlatform,
    resolveShortcut,
    SHORTCUTS,
    shortcutText,
} from '../../src/app/ui/shortcuts';
import type { KeyEventLike, ShortcutContext } from '../../src/app/ui/shortcuts';

function key(k: string, extra: Partial<KeyEventLike> = {}): KeyEventLike {
    return {
        key: k,
        code: k === ' ' ? 'Space' : `Key${k.toUpperCase()}`,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
        ...extra,
    };
}

const edit: ShortcutContext = { mode: 'edit', dialogOpen: false, focus: 'other' };
const sim: ShortcutContext = { mode: 'sim', dialogOpen: false, focus: 'other' };

describe('shortcut table', () => {
    it('every table entry has a unique key and mode', () => {
        const seen = new Set<string>();
        for (const s of SHORTCUTS) {
            for (const combo of s.combos) {
                // A combo is unique unless the two entries work in different modes.
                const modes = s.mode === 'any' ? ['edit', 'sim'] : [s.mode];
                for (const mode of modes) {
                    const id = `${combo}@${mode}`;
                    expect(seen.has(id), id).toBe(false);
                    seen.add(id);
                }
            }
        }
        const ids = SHORTCUTS.map((s) => s.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe('resolveShortcut', () => {
    it('finds the shortcut for a key', () => {
        expect(resolveShortcut(key('d'), edit)?.id).toBe('draw-tool');
        expect(resolveShortcut(key('V'), edit)?.id).toBe('select-tool');
        expect(resolveShortcut(key('2'), edit)?.id).toBe('sim-mode');
        expect(resolveShortcut(key('?', { shiftKey: true }), edit)?.id).toBe('shortcuts');
    });

    it('a shortcut is ignored when focus is in an input', () => {
        const typing: ShortcutContext = { ...edit, focus: 'text' };
        expect(resolveShortcut(key('d'), typing)).toBeNull();
        expect(resolveShortcut(key('z', { ctrlKey: true }), typing)).toBeNull();
        expect(resolveShortcut(key('Delete'), typing)).toBeNull();
        expect(resolveShortcut(key('?'), typing)).toBeNull();
    });

    it('on a dropdown or checkbox, Ctrl shortcuts such as Undo work but single keys do not', () => {
        const onControl: ShortcutContext = { ...edit, focus: 'control' };
        expect(resolveShortcut(key('z', { ctrlKey: true }), onControl)?.id).toBe('undo');
        expect(resolveShortcut(key('z', { ctrlKey: true, shiftKey: true }), onControl)?.id).toBe(
            'redo'
        );
        expect(resolveShortcut(key('d'), onControl)).toBeNull();
        expect(resolveShortcut(key('Delete'), onControl)).toBeNull();
        expect(resolveShortcut(key('Escape'), onControl)?.id).toBe('deselect');
    });

    it('Escape still works while typing', () => {
        expect(resolveShortcut(key('Escape'), { ...edit, focus: 'text' })?.id).toBe('deselect');
    });

    it('is ignored while a dialog is open', () => {
        expect(resolveShortcut(key('d'), { ...edit, dialogOpen: true })).toBeNull();
        expect(resolveShortcut(key('?'), { ...edit, dialogOpen: true })).toBeNull();
    });

    it('leaves Space, Delete and Backspace to a focused button, but not letters', () => {
        const onButton: ShortcutContext = { ...sim, focus: 'button' };
        expect(resolveShortcut(key(' '), onButton)).toBeNull();
        expect(resolveShortcut(key('Delete'), { ...edit, focus: 'button' })).toBeNull();
        expect(resolveShortcut(key('1'), onButton)?.id).toBe('edit-mode');
    });

    it('Space starts and pauses in Simulation Mode only', () => {
        expect(resolveShortcut(key(' '), sim)?.id).toBe('start-pause');
        expect(resolveShortcut(key(' '), edit)).toBeNull();
    });

    it('tool keys and undo work in Edit Mode only', () => {
        expect(resolveShortcut(key('d'), sim)).toBeNull();
        expect(resolveShortcut(key('z', { ctrlKey: true }), sim)).toBeNull();
    });

    it('Enter finishes a road in Edit Mode, not on a button', () => {
        expect(resolveShortcut(key('Enter'), edit)?.id).toBe('finish-road');
        expect(resolveShortcut(key('Enter'), sim)).toBeNull();
        expect(resolveShortcut(key('Enter'), { ...edit, focus: 'button' })).toBeNull();
    });

    it('undo and redo use Ctrl or Cmd', () => {
        expect(resolveShortcut(key('z', { ctrlKey: true }), edit)?.id).toBe('undo');
        expect(resolveShortcut(key('z', { metaKey: true }), edit)?.id).toBe('undo');
        expect(resolveShortcut(key('Z', { ctrlKey: true, shiftKey: true }), edit)?.id).toBe('redo');
        expect(resolveShortcut(key('y', { ctrlKey: true }), edit)?.id).toBe('redo');
    });

    it('Ctrl+S and Ctrl+O ask the handler to stop the browser acting', () => {
        const save = resolveShortcut(key('s', { ctrlKey: true }), edit);
        expect(save?.id).toBe('export');
        expect(save?.preventDefault).toBe(true);
        expect(resolveShortcut(key('o', { metaKey: true }), sim)?.id).toBe('import');
    });

    it('leaves browser combinations alone', () => {
        expect(resolveShortcut(key('r', { ctrlKey: true }), edit)).toBeNull();
        expect(resolveShortcut(key('w', { ctrlKey: true }), edit)).toBeNull();
        expect(resolveShortcut(key('F5'), edit)).toBeNull();
        expect(resolveShortcut(key('d', { altKey: true }), edit)).toBeNull();
        expect(resolveShortcut(key('d', { ctrlKey: true }), edit)).toBeNull();
    });

    it('does not repeat one-shot keys when held, but undo does', () => {
        expect(resolveShortcut(key('d', { repeat: true }), edit)).toBeNull();
        expect(resolveShortcut(key('z', { ctrlKey: true, repeat: true }), edit)?.id).toBe('undo');
    });
});

describe('comboOf and labels', () => {
    it('names combinations in lower case', () => {
        expect(comboOf(key('Z', { ctrlKey: true, shiftKey: true }))).toBe('mod+shift+z');
        expect(comboOf(key(' '))).toBe('space');
    });

    it('says Cmd on a Mac and Ctrl elsewhere', () => {
        expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
        expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
        expect(shortcutText('undo', true)).toBe('Cmd+Z');
        expect(shortcutText('undo', false)).toBe('Ctrl+Z');
    });
});
