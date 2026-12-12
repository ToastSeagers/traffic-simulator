/**
 * The only import path for `src/app/`. Nothing in `src/sim/` may touch the DOM, the map library or
 * `src/app/` (enforced by tsconfig.sim.json and the ESLint rules).
 */
export { Simulation } from './simulation';
export type { SimulationOptions } from './simulation';
export { MetricsCollector, resolveWarmup, MAX_SERIES_SAMPLES } from './metrics';
export type {
    SimMetrics,
    MetricSeries,
    RunConfig,
    ApproachMetrics,
    StopMetrics,
    TypeMetrics,
} from './metrics';
export {
    BAY_OFFSET_LANES,
    DEFAULT_STOP_CHANCE,
    DWELL_LIMITS,
    MAX_STOPS_PER_ROAD,
    MAX_STOP_NAME,
    MIN_STOP_GAP,
    STOP_KINDS,
    clampStopPosition,
    cloneStops,
    defaultDwellMean,
    defaultStopSettings,
    isStopKind,
    readStopList,
    sortedStops,
    stopRange,
    stopsKey,
} from './stops';
export type { RoadStop, StopKind, StopSettings } from './stops';
export { SimClock, DEFAULT_STEPS_PER_SECOND } from './clock';
export { PhysicsEngine } from './physics';
export type { PhysicsOptions } from './physics';
export { Vehicle } from './vehicle';
export {
    LANE_WIDTH_METRES,
    MAX_LANES,
    clampLaneCount,
    connectedLane,
    isLaneCount,
    laneOffsetMetres,
    lanesInto,
    LANE_ARROWS,
    allLanesMask,
    arrowsFromTurnLanes,
    defaultArrows,
    isLaneArrow,
    maskHas,
    sortedArrows,
    trimArrows,
} from './lanes';
export type { LaneArrow, LaneBlock, LaneJoin } from './lanes';
export { laneSpan } from './lanes';
export {
    availableArrows,
    effectiveArrows,
    entryLanes,
    laneMaskFor,
    paintedArrows,
    requiredLane,
} from './laneConnections';
export {
    CAPE_TOWN_TYPICAL_MIX,
    CAR,
    VEHICLE_TYPES,
    VEHICLE_TYPE_IDS,
    desiredSpeed,
    isAllCars,
    isVehicleTypeId,
    normaliseMix,
    pickVehicleType,
    sameMix,
    vehicleType,
} from './vehicleTypes';
export type { MobilParams, VehicleMix, VehicleType, VehicleTypeId } from './vehicleTypes';
export {
    createRng,
    deriveStream,
    hashSeed,
    isValidSeed,
    RngStreams,
    DEFAULT_SEED,
    MAX_SEED,
} from './rng';
export type { Rng } from './rng';
export {
    Graph,
    Node,
    Edge,
    MapFileError,
    MAP_FILE_VERSION,
    isNodeType,
    copyOsmFields,
    OSM_ATTRIBUTION,
    OSM_LICENSE,
} from './graph';
export { cachedEdgeLength, distanceAlongEdge, positionAlongEdge } from './geometry';
export { HIGHWAY_CLASSES } from './types';
export type { ChangeReason } from './graph';
export {
    TrafficLightSystem,
    TrafficLightController,
    groupEdgesIntoPhases,
    getPhaseGreenSeconds,
    setPhaseGreenSeconds,
    getCardinalDirection,
    DEFAULT_GREEN_SECONDS,
} from './signals';
export type { PhaseGroup } from './signals';
export {
    DEFAULT_ACTUATED,
    DEFAULT_DETECTORS,
    actuatedOf,
    detectorsOf,
    isActuated,
    DEFAULT_AMBER_SECONDS,
    DEFAULT_ALL_RED_SECONDS,
    MAX_PHASES,
    addMovement,
    addPhase,
    approachHeading,
    autoPlan,
    bannedMovements,
    clonePlan,
    cycleSeconds,
    describeMovement,
    effectivePlan,
    incomingEdgesOf,
    movePhase,
    moveMovement,
    movementKey,
    planKey,
    planProblems,
    possibleMovements,
    removeMovement,
    removePhase,
    samePlan,
} from './signalPlan';
export {
    describeLaneGroup,
    effectiveLanes,
    hasLaneChoice,
    laneWords,
    lanesOffered,
    setMovementLanes,
    staleLanes,
    toggledGroup,
} from './laneGroups';
export type { ClashSource, MovementEdges, PlanProblem } from './signalPlan';
export { allowTurn, banTurn, bansKey, isTurnBanned } from './bannedTurns';
export {
    applyGroup,
    createGroupAlong,
    cycleHint,
    groupProblems,
    lightsAlong,
    memberPlan,
    memberPositions,
    memberTravelSeconds,
    newGroupId,
    platoonLinkSeconds,
    START_UP_LOST_SECONDS,
    phaseStartSeconds,
    referencePhaseFor,
    roadLength,
    routeEdges,
    suggestOffsets,
    withOffsets,
} from './coordination';
export type { CycleHint, OffsetSuggestion } from './coordination';
export { MAX_GROUPS, cloneGroup, wrapSeconds } from './coordinationFile';
export { DETECTOR_LENGTH, laneOccupied } from './detectors';
export { traceCorridor } from './timeSpace';
export type { CorridorTrace, TraceBar, TraceLight, TraceVehicle } from './timeSpace';
export { buildJunctions } from './junctions';
export { buildMerges, EMPTY_MERGES, mergeApplies, mergeOrder, mergeProblem } from './merges';
export type { MergeJoin, MergeTable } from './merges';
export { findRoute, RouteCache, classifyTurn } from './routing';
export type { Route, TurnKind } from './routing';
export { checkDemand, validateDemand, isValidRate, ArrivalGenerator } from './demand';
export type { DemandProblem, DemandProblemReason } from './demand';
export {
    applyScenario,
    applyScenarioJSON,
    diffAgainstBase,
    listChanges,
    sanitiseOverrides,
    parseScenarios,
    countChanges,
    emptyOverrides,
    cleanName,
    newScenarioId,
    uniqueName,
    DEFAULT_SCENARIO_RUN,
    LAYOUT_LOCKED_MESSAGE,
    MAX_SCENARIOS,
} from './scenario';
export type { ChangeLine, DiffResult } from './scenario';
export {
    getDistanceInMetres,
    bearingRadians,
    nearestPointOnPath,
    edgePath,
    controlSegmentOfPath,
    controlSegmentMidpoint,
    PATH_STRAY_FRACTION,
    PATH_STRAY_FLOOR_METRES,
    PATH_OVERSHOOT_FRACTION,
    PATH_OVERSHOOT_FLOOR_METRES,
    PATH_SAMPLE_SPACING_METRES,
} from './geometry';
export type { VehiclePosition } from './geometry';
export { LIMITS, validateNumber } from './validate';
export type { NumberLimits, NumberRules, NumberResult } from './validate';
export type {
    BannedTurn,
    LatLng,
    NodeType,
    EndControl,
    LightState,
    MapView,
    Bounds,
    HighwayClass,
    OsmSource,
    PhaseTimings,
    PlanMovement,
    ActuatedPhase,
    CoordinationGroup,
    CoordinationMember,
    DetectorSpec,
    Recall,
    SignalMode,
    SignalPhase,
    SignalPlan,
    NodeJSON,
    EdgeJSON,
    GraphJSON,
    RunSettings,
    DemandEntry,
    ScenarioJSON,
    ScenarioOverrides,
    ScenarioRun,
} from './types';
export {
    runSimulation,
    buildRunGraph,
    RunError,
    CHUNK_SECONDS,
    SERIES_SECONDS,
    MAX_RUN_SECONDS,
} from './runner';
export type {
    RunRequest,
    RunResult,
    RunProgress,
    RunHooks,
    SeriesPoint,
    WorkerRequest,
    WorkerResponse,
} from './runner';
export {
    mean,
    sampleSd,
    summarise,
    pairedDifference,
    verdictFor,
    minimumEffect,
    MIN_EFFECT,
    tQuantile975,
} from './stats';
export type { Summary, PairedDifference, Verdict, Direction, FigureKind, MinEffect } from './stats';
export {
    compareRuns,
    runProblem,
    CompareError,
    BACKLOG_MIN_WAITING,
    BACKLOG_FRACTION,
} from './compare';
export type {
    CompareInput,
    Comparison,
    ComparisonRow,
    ScenarioRuns,
    ProposalCell,
    Cell,
    RowVerdict,
    ExcludedRun,
    RunProblem,
    MeasureUnit,
    MeasureGroup,
} from './compare';
export {
    buildProvenance,
    canonicalJson,
    sha256Hex,
    shortHash,
    provenanceDifferences,
    sameFigures,
} from './provenance';
export type { Provenance, ProvenanceInput, ProvenanceScenario } from './provenance';
export {
    WEBSTER,
    websterCycle,
    websterGreens,
    websterPlan,
    phaseLostSeconds,
    phaseFlowRatios,
    movementFlows,
    intergreenSeconds,
    distributeSeconds,
    shortestCycle,
    withGreens,
} from './webster';
export type { WebsterParams, WebsterPlan } from './webster';
export {
    optimiseSignals,
    prepareOptimise,
    signalisedJunctions,
    overridesWithPlans,
    optimisedMap,
    scoreOf,
    OptimiseError,
    DEFAULT_OPTIMISE,
    SEARCH_SEED_START,
    CANDIDATE_ID,
} from './optimise';
export type {
    OptimiseScope,
    OptimiseSettings,
    OptimiseRequest,
    OptimiseProgress,
    OptimiseHooks,
    OptimiseStage,
    OptimiseSetup,
    OptimiseResult,
    JunctionSetup,
    JunctionResult,
    PhaseTimes,
    Finalist,
} from './optimise';
export {
    BEHAVIOUR_KEYS,
    BEHAVIOUR_LABELS,
    BEHAVIOUR_LIMITS,
    DEFAULT_BEHAVIOUR,
    behaviourText,
    behaviourValueText,
    carTypeFor,
    cloneBehaviour,
    isDefaultBehaviour,
    isValidBehaviour,
    readBehaviour,
    roundBehaviourValue,
    sameBehaviour,
} from './behaviour';
export type { Behaviour, BehaviourKey } from './behaviour';
export { Probe, countMatches, routePasses } from './probes';
export type { CountProbe, ProbeResult, ProbeSpec, QueueProbe, TravelProbe } from './probes';
export {
    OBSERVATION_COLUMNS,
    formatTime,
    junctionLabel,
    parseObservations,
    parseTime,
    parseVehicleClass,
    peakHour,
    resolveObservations,
    rowsWithin,
    splitCsv,
} from './observations';
export type {
    CountMeasure,
    HoldOut,
    LineError,
    Measure,
    ObservationKind,
    ObservationRow,
    ObservationSet,
    ParsedObservations,
    QueueMeasure,
    ResolvedObservations,
    TravelMeasure,
} from './observations';
export {
    CALIBRATION_SEED_START,
    CALIBRATION_TARGETS,
    CalibrationError,
    DEFAULT_CALIBRATE,
    DEFAULT_FIT_DEMAND,
    SEARCH_RANGES,
    calibrateBehaviour,
    calibrationProblem,
    compareMeasures,
    evaluateObservations,
    fitDemand,
    flatMap,
    geh,
    probeSpecFor,
    scenarioOverridesWith,
    summariseSet,
    tripCounts,
    tripsFromCounts,
    worsenedByFit,
} from './calibrate';
export type {
    CalibrateRequest,
    CalibrateResult,
    CalibrateSettings,
    CalibrationHooks,
    CalibrationProgress,
    Evaluation,
    FitDemandRequest,
    FitDemandResult,
    FitDemandSettings,
    KindSummary,
    MeasureRow,
    RunSettings as CalibrationRunSettings,
    SearchRange,
    SetSummary,
    TripsFromCountsResult,
} from './calibrate';
export {
    MINIMUM_DISCHARGE_GREEN_SECONDS,
    SATURATION_REFERENCE,
    dischargeGraph,
    measureDischarge,
} from './discharge';
export type { DischargeOptions, DischargeResult } from './discharge';
