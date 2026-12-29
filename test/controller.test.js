import test from 'node:test';
import assert from 'node:assert/strict';
import {gaugeController} from '../src/controller.js';

test('optional units, a shared fallback and zero readings work together', () => {
    const update = gaugeController(), readings = [];
    const transition = () => {};
    for (const indicator of ['fuel.left', 'fuel.right', 'fuel.right']) {
        update.register((n, t) => {
            assert.equal(t, transition);
            readings.push(n);
        }, indicator);
    }
    assert.deepEqual(update.indicators(), ['fuel.left', 'fuel.right']);
    assert.equal(update.mappedMetrics(), null);
    update({metrics: {fuel: 0}}, transition);
    assert.deepEqual(update.mappedMetrics(), ['fuel']);
    assert.deepEqual(readings, [0, 0, 0]);
});

test('late and partial frames choose only the most specific source seen', () => {
    const update = gaugeController(), left = [], right = [];
    update.register(v => left.push(v), 'fuel.left.rear');
    update(null);
    update({metrics: null});
    update({metrics: {}});
    update({metrics: {'fuel.right': 0}});
    update({metrics: {fuel: 1}});
    update.register(v => right.push(v), 'fuel.right');
    update({metrics: {fuel: 2, 'fuel.left': 3, 'fuel.right': 4}});
    update({metrics: {fuel: 5}});
    update({metrics: {'fuel.left.rear': 6, 'fuel.left': 7}});
    update({metrics: {'fuel.left.rear': null}});
    assert.deepEqual(left, [1, 3, 6]);
    assert.deepEqual(right, [4]);
    assert.deepEqual(update.mappedMetrics(), ['fuel.left.rear', 'fuel.right']);
});

test('converts each target unit, retaining and refreshing sparse metadata', () => {
    const update = gaugeController(), metres = [], cm = [];
    update.register(v => metres.push(v), 'length.a', 'm');
    update.register(v => cm.push(v), 'length.b', 'cm');
    update({metrics: {length: 2}, units: {length: 'm'}});
    update({metrics: {length: 3}});
    update({metrics: {length: 400}, units: {length: 'cm'}});
    assert.deepEqual(metres, [2, 3, 4]);
    assert.deepEqual(cm, [200, 300, 400]);
});

test('prototype keys are ordinary metric names, including fake dates', () => {
    const update = gaugeController(), values = [];
    update.register(v => values.push(v), '__proto__');
    update.register(v => values.push(v), 'constructor');
    update.fake('__proto__', () => '2026-01-01T12:00:00Z');
    update.fake('constructor', () => 42);
    update(update.fakeMetrics());
    assert.deepEqual(values, [new Date('2026-01-01T12:00:00Z'), 42]);
});

test('a mismatched unit never shows an unconverted number on the dial', t => {
    const update = gaugeController(), values = [];
    t.mock.method(console, 'warn', () => {});
    update.register(v => values.push(v), 'distance', 'm');
    update({metrics: {distance: 45}, units: {distance: 's'}});
    update({metrics: {distance: 25}, units: {distance: 'cm'}});
    assert.deepEqual(values, [0.25]);
});

test('contributed speedometer is available from the gallery entry point', async () => {
    const {contrib} = await import('../src/g3-contrib.js');
    const dial = contrib.engine.speedometer.BMW();
    assert.equal(dial.metric(), 'speed');
    assert.equal(dial.unit(), 'mph');
    assert.deepEqual(dial.measure().domain(), [0, 160]);
    assert.deepEqual(dial.measure().range(), [-120, 120]);
});

test('compact galleries adjust their layout without mutating the default', async () => {
    const {createGallery, gallery} = await import('../src/g3-contrib.js');
    const single = createGallery(1);
    assert.equal(single.contrib.width(), 320);
    assert.equal(single.pointers.width(), 240);
    assert.equal(gallery.contrib.width(), 1280);
    assert.ok(single.contrib.height() > gallery.contrib.height());
    assert.throws(() => createGallery(0), RangeError);
});
