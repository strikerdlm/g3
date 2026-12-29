import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {gaugeController} from '../src/controller.js';
import {subscribe} from '../src/updates.js';

function clock(t) {
    let tick;
    t.mock.method(globalThis, 'setInterval', fn => { tick = fn; return 10; });
    t.mock.method(globalThis, 'clearInterval', id => { assert.equal(id, 10); tick = null; });
    return () => tick?.();
}

test('polls one request at a time and cancels even a late completion', async t => {
    const tick = clock(t);
    const update = gaugeController(), readings = [], requests = [];
    update.register(n => readings.push(n), 'rpm.left');
    t.mock.method(globalThis, 'fetch', (url, {signal}) => new Promise(resolve => {
        requests.push({url, signal, finish: data => resolve({ok: true, json: async () => data})});
    }));
    const endpoint = new URL('https://example.invalid/engine?flight=7');
    const stop = subscribe(update, null, endpoint, 250);
    t.after(stop);
    tick();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url.searchParams.get('units'), 'true');
    requests[0].finish({latest: 42, metrics: {rpm: 2100}});
    await setImmediate();
    tick();
    assert.deepEqual(Object.fromEntries(requests[1].url.searchParams), {
        flight: '7', latest: '42', units: 'false', metrics: 'rpm'
    });
    assert.equal(endpoint.search, '?flight=7');
    stop();
    assert(requests[1].signal.aborted);
    requests[1].finish({latest: 43, metrics: {rpm: 0}});
    await setImmediate();
    tick();
    assert.deepEqual(readings, [2100]);
    assert.equal(requests.length, 2);
});

test('retries failed and malformed responses from the last good cursor', async t => {
    const tick = clock(t);
    const update = gaugeController(), readings = [], cursors = [];
    update.register(n => readings.push(n), 'speed');
    const replies = [
        {ok: true, json: async () => ({latest: 12, metrics: {speed: 20}})},
        {ok: false, status: 503},
        {ok: true, json: async () => ({latest: 18})},
        {ok: true, json: async () => ({latest: 20, metrics: {speed: 30}})}
    ];
    t.mock.method(globalThis, 'fetch', async url => {
        cursors.push(url.searchParams.get('latest'));
        return replies.shift();
    });
    const warn = t.mock.method(console, 'warn', () => {});
    const stop = subscribe(update, null, 'https://example.invalid/data', 100);
    t.after(stop);
    await setImmediate();
    await tick();
    await tick();
    await tick();
    assert.deepEqual(cursors, ['0', '12', '12', '12']);
    assert.deepEqual(readings, [20, 30]);
    assert.equal(warn.mock.callCount(), 1);
});

test('configures the stream before opening, ignores bad events and closes it', t => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'EventSource');
    let stream;
    globalThis.EventSource = class {
        constructor(url) { this.address = String(url); stream = this; }
        close() { this.closed = true; }
    };
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'EventSource', previous);
        else delete globalThis.EventSource;
    });
    t.mock.method(console, 'warn', () => {});
    const update = gaugeController(), values = [];
    update.register(v => values.push(v), 'speed');
    update.register(v => values.push(v), 'fuel');
    const stop = subscribe(update, null, 'https://example.invalid/data?type=sim', 0);
    assert.equal(new URL(stream.address).searchParams.get('indicators'), 'speed,fuel');
    assert.equal(new URL(stream.address).searchParams.get('type'), 'sim');
    stream.onmessage({data: '['});
    stream.onmessage({data: '{"metrics":{"fuel":5}}'});
    assert.deepEqual(values, [5]);
    stop();
    assert.equal(stream.closed, true);
    assert.equal(stream.onmessage, null);
});

test('fake data stops with the rendered panel', t => {
    const tick = clock(t);
    const update = gaugeController(), values = [];
    update.fake('rpm', () => 800);
    update.register(v => values.push(v), 'rpm');
    const stop = subscribe(update, null, null, 500);
    tick();
    stop();
    tick();
    assert.deepEqual(values, [800]);
});
