import * as g3 from './g3.js';
// register contributed gauge definitions
import {contrib} from './contrib/__index__.js';


function flatten(o, ks) {
    ks ??= [];
    return [].concat(
        ...Object.entries(o).map(([k, v]) => {
            const kks = ks.concat([k]);
            return (v !== null && typeof(v) == 'object')
                ? flatten(v, kks) : [[kks, v]];
      })
    )
}

const gauges = flatten(contrib).map(([ks, f]) => [ks.join('.'), f()]),
    pointers = Object.keys(g3.pointers);


// Use fewer columns on compact screens without changing the default layout.
export function createGallery(columns = 4) {
    if (!Number.isInteger(columns) || columns < 1) throw new RangeError('Expected a positive column count');
    return {
        contrib: g3.panel()
            .width(320*columns).height(320*Math.ceil(gauges.length/columns) + 40)
            .append(
                ...gauges.map(
                    ([k, g], i) => g3.put()
                        .x(320*(i%columns)+160).y(320*Math.floor(i/columns)+160).scale(1.28)
                        .append(g, g3.gaugeLabel(k).y(120))
                )
            ),
        pointers: g3.panel()
            .width(240*columns).height(240*Math.ceil(pointers.length/columns) + 40)
            .append(
                ...pointers.map(
                    (k, i) => g3.put()
                        .x(240*(i%columns) + 120).y(240*Math.floor(i/columns) + 120)
                        .append(
                            g3.gauge('pointer-' + k).append(
                                g3.axisLine().style('stroke: #333'),
                                g3.indicatePointer().shape(k),
                            ),
                            g3.gaugeLabel(k).y(110).size(15)
                        )
                )
            ),
    };
}

export const gallery = createGallery();

export * from './g3.js';
export * from './contrib/__index__.js';
