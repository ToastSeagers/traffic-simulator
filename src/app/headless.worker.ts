import { RunError, runSimulation } from '../sim';
import type { WorkerRequest, WorkerResponse } from '../sim';

/*
 * The Web Worker shell (EXP-02). All the work is in runSimulation (src/sim/runner.ts); this file
 * only receives one request, reports progress about four times a second and posts the answer.
 * A run cannot hear a cancel while it is busy, so the page cancels by terminating the worker.
 */

interface WorkerScope {
    onmessage: ((event: { data: WorkerRequest }) => void) | null;
    postMessage(message: WorkerResponse): void;
}
const scope = self as unknown as WorkerScope;

const PROGRESS_GAP_MS = 250;

scope.onmessage = (event) => {
    const { request } = event.data;
    let lastSent = 0;
    try {
        const result = runSimulation(request, {
            onProgress: (progress) => {
                const now = Date.now();
                if (now - lastSent < PROGRESS_GAP_MS) return;
                lastSent = now;
                scope.postMessage({ type: 'progress', ...progress });
            },
        });
        scope.postMessage({ type: 'done', result });
    } catch (error) {
        const message =
            error instanceof RunError
                ? error.message
                : 'The run stopped because of an unexpected problem.';
        scope.postMessage({ type: 'error', message });
    }
};
