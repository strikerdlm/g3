import configureMeasurements, {allMeasures} from 'convert-units';

// Rollup uses the ESM entry. Node exposes the CommonJS default on the namespace.
const configure = configureMeasurements.default || configureMeasurements;
export const convertUnits = configure(allMeasures),
    knownUnits = convertUnits().possibilities();

export var activeController;  // current context for gauges to register with

function maybeConvert(value, from, to) {
    if (from && to && from !== to) {
        try {
            return convertUnits(value).from(from).to(to);
        } catch (err) {
            console.warn('Unit conversion error: ' + err.message);
            return;
        }
    }
    if (typeof value === 'string' && /^\d{4}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d/.test(value)) {
        return new Date(value);
    }
    return value;
}

export function gaugeController() {
    const callbacks = new Map(),
        fakes = new Map(),
        sources = new Set(),
        units = new Map();
    let bindings = null;

    // Deltas can omit unchanged readings. Once fuel.left has appeared, a
    // later update to fuel alone must not move the left needle.
    function bind() {
        const result = new Map();
        for (const [indicator, targets] of callbacks) {
            let source = indicator;
            while (!sources.has(source)) {
                const dot = source.lastIndexOf('.');
                if (dot < 0) break;
                source = source.slice(0, dot);
            }
            if (!sources.has(source)) continue;

            // Separate indicators can fall back to one source. Convert once
            // for each target unit, then update every associated instrument.
            if (!result.has(source)) result.set(source, new Map());
            const group = result.get(source);
            for (const [unit, handlers] of targets) {
                if (!group.has(unit)) group.set(unit, []);
                group.get(unit).push(...handlers);
            }
        }
        return result;
    }

    function gaugeController(data, transition) {
        if (!data || !data.metrics || typeof data.metrics !== 'object' || Array.isArray(data.metrics)) return;
        if (data.units) {
            for (const [name, unit] of Object.entries(data.units)) units.set(name, unit);
        }
        const metrics = Object.keys(data.metrics);
        const previous = sources.size;
        for (const name of metrics) sources.add(name);
        if (!bindings || sources.size !== previous) bindings = bind();

        for (const name of metrics) {
            const targets = bindings.get(name);
            const raw = data.metrics[name];
            if (!targets || raw == null) continue;
            for (const [unit, handlers] of targets) {
                const value = maybeConvert(raw, units.get(name), unit);
                if (value === undefined) continue;
                for (const update of handlers) update(value, transition);
            }
        }
    }

    gaugeController.register = function(updater, metric, unit) {
        if (!metric) return;
        if (!callbacks.has(metric)) callbacks.set(metric, new Map());
        const targets = callbacks.get(metric);
        unit = unit || '';
        if (!targets.has(unit)) targets.set(unit, []);
        targets.get(unit).push(updater);
        bindings = null;
    };
    gaugeController.fake = function(metric, generator) {
        fakes.set(metric, generator);
    };
    gaugeController.fakeMetrics = function() {
        return {
            latest: 0,
            units: {},
            metrics: Object.fromEntries(Array.from(fakes, ([name, generate]) => [name, generate()]))
        };
    };
    gaugeController.indicators = () => Array.from(callbacks.keys());
    gaugeController.mappedMetrics = () => bindings && Array.from(bindings.keys());
    activeController = gaugeController;
    return gaugeController;
}
