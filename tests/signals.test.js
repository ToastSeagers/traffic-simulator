import { describe, it, expect } from 'vitest';
import { TrafficLightSystem } from '../src/trafficLights.js';
import { crossroads, makeGraph } from './helpers.js';

function setup() {
    const { graph, edges, junction } = crossroads();
    const lights = new TrafficLightSystem();
    lights.init(graph);
    const [phase0, phase1] = lights.controllers.get(junction.id).phases;
    let t = 0; // milliseconds of simulated time
    // Steps in 100 ms (the controller throws away overshoot, so step size matters).
    const advanceTo = (seconds) => {
        while (t < seconds * 1000 - 1e-6) {
            lights.update(100);
            t += 100;
        }
    };
    const states = (list) => list.map((e) => lights.getState(e));
    return { lights, edges, phase0, phase1, advanceTo, states };
}

describe('traffic light cycle (default 15 s greens)', () => {
    it('starts with phase 0 green and the others red', () => {
        const { phase0, phase1, states } = setup();
        expect(states(phase0)).toEqual(['green', 'green']);
        expect(states(phase1)).toEqual(['red', 'red']);
    });

    it('is still green at 14.9 s', () => {
        const { phase0, advanceTo, states } = setup();
        advanceTo(14.9);
        expect(states(phase0)).toEqual(['green', 'green']);
    });

    it('is amber at 15.1 s', () => {
        const { phase0, phase1, advanceTo, states } = setup();
        advanceTo(15.1);
        expect(states(phase0)).toEqual(['amber', 'amber']);
        expect(states(phase1)).toEqual(['red', 'red']);
    });

    it('is all red at 18.1 s', () => {
        const { edges, advanceTo, states } = setup();
        advanceTo(18.1);
        expect(states(edges)).toEqual(['red', 'red', 'red', 'red']);
    });

    it('turns the other pair green at 20.1 s', () => {
        const { phase0, phase1, advanceTo, states } = setup();
        advanceTo(20.1);
        expect(states(phase1)).toEqual(['green', 'green']);
        expect(states(phase0)).toEqual(['red', 'red']);
    });

    it('wraps back to phase 0 after a full cycle (40 s)', () => {
        const { phase0, phase1, advanceTo, states } = setup();
        advanceTo(40.1);
        expect(states(phase0)).toEqual(['green', 'green']);
        expect(states(phase1)).toEqual(['red', 'red']);
    });
});

describe('getState', () => {
    it('is green for an edge that ends at a node that is not a traffic light', () => {
        const { graph, edges } = makeGraph({ nodes: [[0, 0], [0.01, 0]], edges: [[0, 1]] });
        const lights = new TrafficLightSystem();
        lights.init(graph);
        expect(lights.getState(edges[0])).toBe('green');
    });

    it.todo('timings follow the approach, not its position in the list'); // BUG-08
});
