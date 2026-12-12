import type { JunctionResult, OptimiseProgress, OptimiseResult } from '../../sim';

/*
 * The signal timing optimiser in plain words (EXP-07). Pure, tested without a page. The verdict
 * uses the language of Compare scenarios (EXP-03): only a 95% range of the difference that lies
 * wholly below zero counts as better; anything else is "no clear improvement found".
 */

/** Said wherever a result is shown. */
export const OPTIMISE_CAVEATS = [
    'Pedestrian time is not modelled: no time is kept for people to cross, so a real light may need longer greens than these.',
    'The results are only as good as the trip figures you typed in. Check them against a count before you rely on a plan.',
];

/** The value of the "All lights" choice in the light picker. */
export const ALL_LIGHTS = 'all';

/** The choices of the light picker: each light, then all of them with one cycle when there are two or more. */
export function scopeChoices(
    lights: readonly { nodeId: string; name: string }[]
): { value: string; label: string }[] {
    const out = lights.map((l) => ({ value: l.nodeId, label: l.name }));
    if (lights.length > 1)
        out.push({ value: ALL_LIGHTS, label: 'All lights, with one shared cycle' });
    return out;
}

/**
 * Whether the panel must forget its message, result and warnings (BUG-27): the map was replaced
 * (New, Open, Import, an example, a share link, autosave restore) or the list of lights changed.
 * An ordinary edit that leaves the lights alone keeps them.
 */
export function shouldResetOptimise(
    reason: 'edit' | 'import' | null,
    previousSignature: string,
    nextSignature: string
): boolean {
    return reason === 'import' || previousSignature !== nextSignature;
}

/** Minutes and seconds, "1:05". */
export function clockText(ms: number): string {
    const total = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** The best plan so far in a few words: "60 s cycle, greens 36 and 14 s". */
export function bestPlanText(best: { cycle: number | null; greens: number[][] }): string {
    const cycle = best.cycle === null ? 'current cycles' : `${best.cycle} s cycle`;
    if (best.greens.length !== 1) return cycle;
    const greens = best.greens[0] ?? [];
    const list =
        greens.length <= 1
            ? `${greens[0] ?? 0} s`
            : `${greens.slice(0, -1).join(', ')} and ${greens[greens.length - 1]} s`;
    return `${cycle}, greens ${list}`;
}

/** The progress line under the buttons. */
export function progressText(p: OptimiseProgress): string {
    if (p.stage === 'final') {
        return 'Running the best few plans again, with more and longer runs.';
    }
    if (p.stage === 'check') {
        return 'Checking the best plan against the current one, on traffic the search never saw.';
    }
    const tried =
        p.candidates === 0
            ? 'trying the first plans'
            : `${p.candidates} ${p.candidates === 1 ? 'plan' : 'plans'} tried`;
    const best = p.best
        ? ` Best so far: ${bestPlanText(p.best)}, mean delay ${p.best.meanDelay.toFixed(1)} s.`
        : '';
    return `Searching: ${tried}, ${clockText(p.elapsedMs)} of ${clockText(p.budgetMs)} used.${best}`;
}

/** The verdict in one or two sentences, for the panel and the top of the results. */
export function verdictText(result: OptimiseResult): string {
    const row = result.comparison.rows.find((r) => r.key === 'delay');
    const cell = row?.proposals[0];
    const runs = result.checkSeeds.length;
    if (result.improved && cell?.diff.summary) {
        const s = cell.diff.summary;
        const range =
            s.low !== null && s.high !== null
                ? ` (95% range ${Math.abs(s.high).toFixed(1)} to ${Math.abs(s.low).toFixed(1)} s)`
                : '';
        return `Better: the optimised plan cuts mean delay by ${Math.abs(s.mean).toFixed(1)} s a vehicle${range}, over ${runs} runs on fresh traffic.`;
    }
    const why = result.keptCurrent
        ? 'The search found nothing better than the current plan.'
        : result.verdict === 'worse'
          ? 'The best plan the search found was worse on fresh traffic.'
          : result.verdict === 'unreliable'
            ? 'Some check runs gridlocked or left a long queue waiting to enter, so there is no verdict.'
            : 'The best plan the search found was not clearly better on fresh traffic.';
    return `No clear improvement found. ${why} The current plan is kept.`;
}

/**
 * "Main road, from South" as "from the south at Main road"; any other label as "on" that label. The
 * tail that tells two roads from the same side apart stays: "Main road, from South (Rhodes Drive)"
 * is "from the south at Main road (Rhodes Drive)".
 */
function approachWords(label: string): string {
    const m = /^(.*), from ([A-Za-z-]+)( \(.*\)|, road \d+)?$/.exec(label);
    return m ? `from the ${(m[2] as string).toLowerCase()} at ${m[1]}${m[3] ?? ''}` : `on ${label}`;
}

/**
 * Warnings about what the average hides, in plain words. The optimiser scores mean delay over all
 * cars, so a plan can be better overall while one road waits much longer, and it changes cycle
 * lengths without touching offsets. Nothing here changes the search or the verdict.
 */
export function optimiseWarnings(result: OptimiseResult): string[] {
    const out: string[] = [];
    // "Clearly worse" is the Compare verdict (src/sim/stats.ts verdictFor): the 95% range wholly
    // above zero and the rise at least the minimum effect, so noise never triggers it.
    for (const row of result.comparison.rows) {
        if (row.group !== 'approach' || row.metric !== 'mean_delay_s' || row.item === null)
            continue;
        const cell = row.proposals[0];
        if (!cell || cell.verdict !== 'worse') continue;
        const was = row.baseline.summary?.mean;
        const now = cell.summary?.mean;
        if (was === undefined || now === undefined) continue;
        out.push(
            `Cars ${approachWords(row.item)} wait ${Math.round(now)} s instead of ${Math.round(was)} s. Check that this is fair before you use the plan.`
        );
    }
    const offset = result.junctions.filter(
        (j) => j.optimisedCycle !== j.currentCycle && (j.currentOffset !== 0 || j.coordinated)
    );
    if (offset.length > 0) {
        const names = offset.map((j) => j.name);
        const list =
            names.length === 1
                ? (names[0] as string)
                : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
        out.push(
            `This plan changes the cycle of ${list}, which ${offset.length === 1 ? 'has' : 'have'} an offset or ${offset.length === 1 ? 'is' : 'are'} in a coordination group. The green wave timing may no longer line up. Run Suggest offsets again after you use the plan.`
        );
    }
    return out;
}

/** Name of the scenario that holds the result: "Optimised: Main Rd / Rosmead". */
export function scenarioNameFor(result: OptimiseResult): string {
    if (result.scope.kind === 'all') return 'Optimised: all lights';
    return `Optimised: ${result.junctions[0]?.name ?? 'light'}`;
}

/** The notes stored with that scenario. */
export function scenarioNotesFor(result: OptimiseResult): string {
    const lines = [
        'Made by the signal timing optimiser. Only cycle lengths and green times were changed.',
        verdictText(result),
    ];
    for (const j of result.junctions) {
        lines.push(
            `${j.name}: ${j.optimisedCycle} s cycle, greens ${j.phases.map((p) => `${p.name} ${p.optimised} s`).join(', ')} (was ${j.currentCycle} s; Webster ${j.websterCycle} s).`
        );
    }
    lines.push(...OPTIMISE_CAVEATS);
    return lines.join('\n');
}

/** How Webster's cycle was worked out, in words. */
export function websterText(j: JunctionResult): string {
    const w = j.webster;
    const y = w.flowRatio.toFixed(2);
    if (w.oversaturated) {
        return `${j.name}: the trips need more than this light can give (Y = ${y}), so Webster's formula has no sensible cycle and ${w.cycle} s, the longest allowed, is used.`;
    }
    const raw = Number.isFinite(w.rawCycle) ? `${w.rawCycle.toFixed(1)} s` : 'no finite cycle';
    return `${j.name}: Y = ${y}, lost time ${w.lostSeconds} s a cycle, Webster's cycle ${raw}, rounded to ${w.cycle} s.`;
}

/** Why the search stopped, for the notes under the result. */
export function searchText(result: OptimiseResult): string {
    const s = result.settings;
    const stop =
        result.stoppedBy === 'budget'
            ? 'It stopped at the time limit and kept the best plan so far.'
            : 'It stopped when no nearby plan was better.';
    return `The search tried ${result.candidates} plans on ${s.screenRuns} runs of ${Math.round(s.screenSeconds / 60)} min each, all on the same traffic. ${stop} The best ${result.finalists.length} were run again ${s.finalRuns} times for ${Math.round(s.finalSeconds / 60)} min, then the winner was checked against the current plan on ${result.checkSeeds.length} fresh runs of ${Math.round(s.checkSeconds / 60)} min (run numbers 1 to ${result.checkSeeds.length}, as Compare scenarios uses).`;
}

/** One block of a timing strip: a green, amber or all-red part of the cycle. */
export interface StripPart {
    kind: 'green' | 'amber' | 'allRed';
    seconds: number;
    /** Share of the cycle, 0 to 1. */
    fraction: number;
    label: string;
}

/** A plan's cycle as strip parts, in the order they run. */
export function stripParts(
    phases: readonly { name: string; amber: number; allRed: number }[],
    greens: readonly number[]
): StripPart[] {
    const cycle = phases.reduce((s, p, i) => s + (greens[i] ?? 0) + p.amber + p.allRed, 0);
    const parts: StripPart[] = [];
    phases.forEach((p, i) => {
        const g = greens[i] ?? 0;
        parts.push({ kind: 'green', seconds: g, fraction: g / cycle, label: `${p.name} ${g} s` });
        parts.push({
            kind: 'amber',
            seconds: p.amber,
            fraction: p.amber / cycle,
            label: `amber ${p.amber} s`,
        });
        if (p.allRed > 0) {
            parts.push({
                kind: 'allRed',
                seconds: p.allRed,
                fraction: p.allRed / cycle,
                label: `all red ${p.allRed} s`,
            });
        }
    });
    return parts;
}
