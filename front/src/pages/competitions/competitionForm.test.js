// AOS26: the checks on the competition's boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { competitionToBody } from './competitionForm.js';

const FILLED = {
  name: 'Spring Cup',
  description: '',
  questionCount: '100',
  examDay: '2027-03-01',
  fromHour: '9',
  toHour: '21',
  timeLimitMinutes: '15',
  seats: '200',
  feeRupees: '150',
  release: 'later',
  releaseDay: '',
  releaseTime: '18:00',
};

test('a filled form: numbers for the API and the fee in paise', () => {
  const [body, found] = competitionToBody(FILLED);
  assert.deepEqual(found, {});
  assert.deepEqual(body, {
    name: 'Spring Cup',
    description: '',
    questionCount: 100,
    examDay: '2027-03-01',
    fromHour: 9,
    toHour: 21,
    timeLimitMinutes: 15,
    seats: 200,
    feePerStudentPaise: 15000,
    resultsReleaseAt: null,
  });
});

test('results at a set time: in India time, and both boxes are needed', () => {
  const timed = { ...FILLED, release: 'timed', releaseDay: '2027-03-02' };
  assert.equal(competitionToBody(timed)[0].resultsReleaseAt, '2027-03-02T12:30:00.000Z');
  const [, found] = competitionToBody({ ...timed, releaseDay: '', releaseTime: '' });
  assert.deepEqual(Object.keys(found), ['releaseDay', 'releaseTime']);
});

test('every empty box is named at once', () => {
  const empty = {
    ...FILLED,
    name: ' ',
    questionCount: '',
    examDay: '',
    timeLimitMinutes: '',
    seats: '',
    feeRupees: '',
  };
  const [, found] = competitionToBody(empty);
  assert.deepEqual(Object.keys(found).sort(), [
    'examDay',
    'feePerStudentPaise',
    'name',
    'questionCount',
    'seats',
    'timeLimitMinutes',
  ]);
});
