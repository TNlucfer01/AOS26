import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barAfterKey, bucketLabel, rangeWords, revenueSentence } from './revenueChartModel.js';

const point = (start, paise, count = 1) => ({ start, paise, count });

test('days and months are said the Indian way', () => {
  assert.equal(bucketLabel('2026-12-05', 'day'), '5 Dec');
  assert.equal(bucketLabel('2026-12-05', 'day', true), '5 Dec 2026');
  assert.equal(bucketLabel('2026-12-01', 'month', true), 'December 2026');
  assert.equal(rangeWords({ from: '2026-12-03', to: '2027-01-01' }), '3 Dec 2026 to 1 Jan 2027');
});

test('the sentence has the total, the days and the best day', () => {
  const data = {
    from: '2026-12-30',
    to: '2027-01-01',
    bucket: 'day',
    totalPaise: 300000,
    count: 3,
    points: [point('2026-12-30', 100000), point('2026-12-31', 200000, 2), point('2027-01-01', 0, 0)],
  };
  const said = revenueSentence(data);
  assert.match(said, /3,000.* received from 3 payments, 30 Dec 2026 to 1 Jan 2027\./);
  assert.match(said, /The most was .*2,000.*, 31 Dec 2026\.$/);
});

test('with no money there is no best day', () => {
  const data = { from: '2026-12-30', to: '2026-12-30', bucket: 'day', totalPaise: 0, count: 0 };
  const said = revenueSentence({ ...data, points: [point('2026-12-30', 0, 0)] });
  assert.match(said, /from 0 payments/);
  assert.doesNotMatch(said, /most/);
});

test('the keys go through the bars and stop at the ends', () => {
  assert.equal(barAfterKey('ArrowRight', null, 5), 0);
  assert.equal(barAfterKey('ArrowLeft', null, 5), 4);
  assert.equal(barAfterKey('ArrowRight', 1, 5), 2);
  assert.equal(barAfterKey('ArrowRight', 4, 5), 4);
  assert.equal(barAfterKey('ArrowLeft', 0, 5), 0);
  assert.equal(barAfterKey('Home', 3, 5), 0);
  assert.equal(barAfterKey('End', 0, 5), 4);
  assert.equal(barAfterKey('Escape', 3, 5), null);
  assert.equal(barAfterKey('Tab', 3, 5), undefined);
});
