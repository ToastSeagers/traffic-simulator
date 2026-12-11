import type { Provenance, RunResult } from '../../sim';
import { fastRunChartSpecs } from '../ui/chartData';
import { csvFile } from './csv';
import type { CsvValue } from './csv';
import { metaLines, runNumbersText } from './meta';
import type { ExportMeta, RunFacts } from './meta';

/*
 * The CSV files for one Fast run (EXP-05). Pure, tested. Long format: one row per figure, with the
 * unit in the metric name (mean_delay_s), so Excel, Sheets and pandas can pivot it.
 */

export function runFacts(
    result: RunResult,
    scenarioName: string,
    provenance?: Provenance
): RunFacts {
    return {
        scenarios: [scenarioName],
        runNumbers: runNumbersText([result.seed]),
        warmupSeconds: result.warmupSeconds,
        durationSeconds: result.durationSeconds,
        provenance,
    };
}

const UNITS =
    '_s is seconds, _cars is a number of cars, _veh_per_h is cars an hour, _kmh is kilometres an hour, ' +
    'stops_per_car is stops for each car. stops_made is the times a taxi or bus pulled up at a stop (stops_hailed of them were taxis stopping for a passenger anywhere on the road), stop_dwell_total_s the seconds they stood there in all, and stop_delay_caused_s the seconds other cars spent stopped behind them in all; the four rows only appear when a taxi or bus stopped. Rows ending _by_type give the figure for one kind of vehicle (car, minibus taxi, bus and so on), named in the approach_or_exit column, and only appear when the map has more than cars. Figures cover the time after the warm-up unless the name says "end".';

/** The rows of the figures file: scenario, run, metric, approach_or_exit, value. */
export function runFigureRows(result: RunResult, scenarioName: string): CsvValue[][] {
    const m = result.metrics;
    const w = m.window;
    const row = (metric: string, item: string | null, value: number | null): CsvValue[] => [
        scenarioName,
        result.seed,
        metric,
        item,
        value,
    ];
    const rows: CsvValue[][] = [
        row('mean_delay_s', null, w.meanDelay),
        row('mean_journey_with_waiting_s', null, w.meanTravelTime),
        row('mean_journey_on_roads_s', null, w.meanTravelTimeInNetwork),
        row('stops_per_car', null, w.stopsPerVehicle),
        ...(w.laneChangesPerVehicle
            ? [row('lane_changes_per_car', null, w.laneChangesPerVehicle)]
            : []),
        ...(m.stops
            ? [
                  row('stops_made', null, m.stops.made),
                  row('stops_hailed', null, m.stops.hailed),
                  row('stop_dwell_total_s', null, m.stops.dwellSeconds),
                  row('stop_delay_caused_s', null, m.stops.delayCausedSeconds),
              ]
            : []),
        row('throughput_veh_per_h', null, w.throughputPerHour),
        row('mean_speed_kmh', null, w.meanSpeed === null ? null : w.meanSpeed * 3.6),
        row('cars_finished', null, w.completed),
        row(
            'longest_queue_cars',
            null,
            m.approaches.reduce((a, x) => Math.max(a, x.maxQueue), 0)
        ),
        row('cars_generated_total', null, m.totals.generated),
        row('cars_on_map_end', null, m.totals.inNetwork),
        row('cars_waiting_to_enter_end', null, m.totals.waitingToEnter),
        row('gridlocked', null, m.gridlocked ? 1 : 0),
    ];
    for (const a of m.approaches) {
        rows.push(row('mean_delay_s', a.label, a.meanDelay));
        rows.push(row('mean_queue_cars', a.label, a.meanQueue));
        rows.push(row('max_queue_cars', a.label, a.maxQueue));
        rows.push(row('cars_served', a.label, a.served));
    }
    for (const e of m.exits) rows.push(row('arriving_veh_per_h', e.name, e.perHour));
    // By vehicle type (ADV-04): only for a run that had more than cars, so an all-cars file is
    // exactly what it was. The type's plain name goes in the approach_or_exit column.
    if (m.byType.some((t) => t.id !== 'car')) {
        for (const t of m.byType) {
            rows.push(row('made_by_type_cars', t.label, t.generated));
            rows.push(row('finished_by_type_cars', t.label, t.completed));
            rows.push(row('mean_journey_by_type_s', t.label, t.meanTravelTime));
            rows.push(row('mean_delay_by_type_s', t.label, t.meanDelay));
        }
    }
    return rows;
}

export function runFiguresCsv(
    result: RunResult,
    scenarioName: string,
    meta: ExportMeta,
    provenance?: Provenance
): string {
    return csvFile({
        comments: metaLines(
            meta,
            'figures of one run',
            runFacts(result, scenarioName, provenance),
            UNITS
        ),
        header: ['scenario', 'run', 'metric', 'approach_or_exit', 'value'],
        rows: runFigureRows(result, scenarioName),
    });
}

/** The chart line ids and the series names they get in the file. */
const SERIES_NAMES: Record<string, string> = {
    'in-network': 'cars_on_map',
    waiting: 'cars_waiting_to_enter',
    'queue-all': 'queue_cars',
    delay: 'mean_delay_s',
};

/** The rows of the minute-by-minute file: scenario, run, time_s, series, value. Simulated time. */
export function runSeriesRows(result: RunResult, scenarioName: string): CsvValue[][] {
    const rows: CsvValue[][] = [];
    for (const spec of fastRunChartSpecs(result.series, result.warmupSeconds)) {
        for (const line of spec.lines) {
            const name = SERIES_NAMES[line.id] ?? line.id;
            spec.t.forEach((t, i) =>
                rows.push([scenarioName, result.seed, t, name, line.y[i] ?? null])
            );
        }
    }
    return rows;
}

export function runSeriesCsv(
    result: RunResult,
    scenarioName: string,
    meta: ExportMeta,
    provenance?: Provenance
): string {
    return csvFile({
        comments: metaLines(
            meta,
            'one reading a minute of simulated time',
            runFacts(result, scenarioName, provenance),
            'time_s is simulated seconds since the start of the run (the warm-up is included). mean_delay_s is the delay of the cars served in that minute. Cars are whole numbers.'
        ),
        header: ['scenario', 'run', 'time_s', 'series', 'value'],
        rows: runSeriesRows(result, scenarioName),
    });
}
