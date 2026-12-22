import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Focus = require('../home/focus.js');
const { next } = Focus;

test('left and right move along the row and stop at the ends', () => {
  assert.equal(next(0, 'ArrowRight', 5), 1, 'right moves');
  assert.equal(next(4, 'ArrowRight', 5), 4, 'stops at the last');
  assert.equal(next(0, 'ArrowLeft', 5), 0, 'stops at the first');
  assert.equal(next(2, 'ArrowUp', 5), 2, 'up does nothing in one row');
});

test('in the control centre grid, arrows move by row and column and stop at the edges', () => {
  const { grid } = require('../home/focus.js');
  assert.equal(grid(0, 'ArrowRight', 3, 8), 1, 'right');
  assert.equal(grid(2, 'ArrowRight', 3, 8), 2, 'stops at the row end');
  assert.equal(grid(1, 'ArrowDown', 3, 8), 4, 'down a row');
  assert.equal(grid(5, 'ArrowDown', 3, 8), 7, 'down into a short last row lands on its last item');
  assert.equal(grid(1, 'ArrowUp', 3, 8), -1, 'up from the top row leaves the grid');
  assert.equal(grid(3, 'ArrowLeft', 3, 8), 3, 'stops at the row start');
});

test('the focus glow takes the logo\'s colour, not its white or black', () => {
  const px = (r, g, b, a = 255) => [r, g, b, a];
  const netflix = [...px(255, 255, 255), ...px(229, 9, 20), ...px(229, 9, 20), ...px(250, 250, 250)];
  assert.equal(Focus.accent(netflix), '229,9,20', 'red from a white tile');
  assert.equal(Focus.accent([...px(0, 0, 0), ...px(255, 255, 255), ...px(30, 30, 30)]), null, 'no colour in black and white');
  assert.equal(Focus.accent([...px(229, 9, 20, 0)]), null, 'see-through pixels ignored');
  assert.equal(Focus.accent(null, '#00A8E1'), '0,168,225', 'falls back to a colourful tile background');
  assert.equal(Focus.accent(null, '#ffffff'), null, 'not a white background');
});
