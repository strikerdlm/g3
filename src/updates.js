// Each rendering owns its cursor and connection. Keep the caller's URL intact.
export function subscribe(controller, transition, url, interval) {
    if (!url) {
        const timer = setInterval(() => controller(controller.fakeMetrics(), transition), interval || 250);
        return () => clearInterval(timer);
    }

    const endpoint = new URL(url);
    if (!interval) {
        endpoint.searchParams.set('indicators', controller.indicators().join(','));
        const source = new EventSource(endpoint);
        source.onmessage = event => {
            let data;
            try {
                data = JSON.parse(event.data);
            } catch {
                console.warn('Ignoring malformed panel event');
                return;
            }
            controller(data, transition);
        };
        return () => {
            source.onmessage = null;
            source.close();
        };
    }

    let latest = 0, pending, stopped = false, failed = false;
    async function poll() {
        // A slow response must never arrive after a newer reading.
        if (stopped || pending) return;
        pending = new AbortController();
        const timeout = setTimeout(() => pending.abort(), Math.max(10000, interval * 2));
        try {
            const request = new URL(endpoint);
            request.searchParams.set('latest', latest);
            request.searchParams.set('units', !latest);
            const mapped = controller.mappedMetrics();
            if (latest && mapped?.length) request.searchParams.set('metrics', mapped.join(','));

            const response = await fetch(request, {signal: pending.signal});
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            if (stopped || pending.signal.aborted) return;
            if (!data?.metrics || typeof data.metrics !== 'object' || Array.isArray(data.metrics)) {
                throw new Error('Missing panel metrics');
            }
            controller(data, transition);
            latest = data.latest ?? latest;
            failed = false;
        } catch (error) {
            // Retain the last good cursor. Report an outage once, then retry.
            if (!stopped && !failed) console.warn('Panel update failed:', error.message);
            failed = true;
        } finally {
            clearTimeout(timeout);
            pending = null;
        }
    }

    const timer = setInterval(poll, interval);
    poll();
    return () => {
        stopped = true;
        clearInterval(timer);
        pending?.abort();
    };
}
