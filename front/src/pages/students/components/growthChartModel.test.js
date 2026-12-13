import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBarSeries, computeChartScale, togglePinnedIndex } from './growthChartModel.js';

test('buildBarSeries returns empty array when there are no results', () => {
  assert.deepEqual(buildBarSeries([]), []);
  assert.deepEqual(buildBarSeries(null), []);
});

test('buildBarSeries maps test results with formatted annotation fields', () => {
  const items = buildBarSeries([
    {
      name: 'Week 1 Speed Test',
      takenAt: '2026-12-05T10:30:00Z',
      levels: [0, 1],
      score: 18,
      outOf: 20,
      accuracyPercent: 90,
      timeTakenSeconds: 330,
      autoSubmitted: false,
    },
  ]);

  assert.equal(items.length, 1);
  assert.deepEqual(items[0], {
    index: 0,
    name: 'Week 1 Speed Test',
    shortDateLabel: '5 Dec',
    fullDateLabel: '5 Dec 2026',
    levelsLabel: 'Pre-level, Level 1',
    scoreLabel: '18/20',
    accuracyPercent: 90,
    accuracyLabel: '90%',
    timeTakenSeconds: 330,
    timeMinutes: 5.5,
    timeLabel: '5:30',
    autoSubmitted: false,
  });
});

test('buildBarSeries handles null metrics and empty levels gracefully', () => {
  const [item] = buildBarSeries([
    {
      name: 'Unmarked Competition',
      takenAt: '2026-12-10T09:00:00Z',
      levels: [],
      score: null,
      outOf: 30,
      accuracyPercent: null,
      timeTakenSeconds: null,
      autoSubmitted: true,
    },
  ]);

  assert.equal(item.levelsLabel, '—');
  assert.equal(item.scoreLabel, '—');
  assert.equal(item.accuracyPercent, null);
  assert.equal(item.accuracyLabel, '—');
  assert.equal(item.timeMinutes, null);
  assert.equal(item.timeLabel, '—');
  assert.equal(item.autoSubmitted, true);
});

test('computeChartScale rounds timeMax up to the next 5 minutes', () => {
  const items = buildBarSeries([
    {
      name: 'T1',
      takenAt: '2026-12-01T00:00:00Z',
      levels: [1],
      score: 10,
      outOf: 10,
      accuracyPercent: 100,
      timeTakenSeconds: 360,
    },
    {
      name: 'T2',
      takenAt: '2026-12-02T00:00:00Z',
      levels: [1],
      score: 8,
      outOf: 10,
      accuracyPercent: 80,
      timeTakenSeconds: 720,
    },
  ]);
  assert.deepEqual(computeChartScale(items), { accuracyMax: 100, timeMax: 15 });

  const shortItems = buildBarSeries([
    {
      name: 'T3',
      takenAt: '2026-12-03T00:00:00Z',
      levels: [1],
      score: 5,
      outOf: 10,
      accuracyPercent: 50,
      timeTakenSeconds: null,
    },
  ]);
  assert.deepEqual(computeChartScale(shortItems), { accuracyMax: 100, timeMax: 5 });
});

test('togglePinnedIndex selects clicked bar and dismisses when clicking the selected bar again', () => {
  assert.equal(togglePinnedIndex(null, 2), 2);
  assert.equal(togglePinnedIndex(2, 1), 1);
  assert.equal(togglePinnedIndex(2, 2), null);
});
