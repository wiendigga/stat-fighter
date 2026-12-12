import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, describe, differences, read } from '../scripts/golden.mjs';

test('results and reports match the golden record (npm run golden shows and updates it)', () => {
  const list = differences(read(), build());
  assert.equal(list.length, 0, `${list.length} differences, the first ones:\n${describe(list.slice(0, 5))}`);
});

test('the comparison forgives only the last digits of decimals', () => {
  const changed = (a, b) => differences({ x: a }, { x: b }).length > 0;
  assert.equal(changed(.8014595543, .8014595544), false); assert.equal(changed('power 0.8014595543', 'power 0.8014595544'), false);
  assert.equal(changed(128, 129), true); assert.equal(changed('N = 128', 'N = 129'), true); assert.equal(changed('N = 1000000000', 'N = 1000000001'), true);
  assert.equal(changed(.80146, .80147), true); assert.equal(changed('per group', 'per arm'), true);
  assert.equal(changed([1], [1, 2]), true); assert.equal(changed({ n: 1 }, {}), true); assert.equal(changed(undefined, { n: 1 }), true);
});
