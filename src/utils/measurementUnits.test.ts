import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LENGTH_ESTIMATE_SETTINGS,
  DEFAULT_MEASUREMENT_SYSTEM,
  METERS_PER_FOOT,
  convertDisplayLength,
  formatLength,
  formatLengthInput,
  formatLengthValue,
  fromMeters,
  getMeasurementSystem,
  parseLengthInput,
  getUnitLabel,
  saveMeasurementSystem,
  toMeters,
  useMeasurementSystem,
} from './measurementUnits';

test('length input parsing keeps precision and supports multi-digit imperial entry', () => {
  // Typing "60" ft must store 18.288 m and display 60.0 ft again (not 5.9 ft).
  const sixtyFeet = parseLengthInput('60', 'imperial', 0.5);
  assert.equal(sixtyFeet, 18.288);
  assert.equal(formatLengthInput(sixtyFeet!, 'imperial', 1, true), '60.0');

  // Small foot values keep their exact conversion through parse/format.
  const fourFeet = parseLengthInput('4', 'imperial');
  assert.equal(fourFeet, 1.219);
  assert.equal(formatLengthInput(fourFeet!, 'imperial'), '4');

  // Metric values parse to meters at millimetre precision; invalid text is ignored.
  assert.equal(parseLengthInput('9.2', 'metric'), 9.2);
  assert.equal(parseLengthInput('', 'metric'), null);
  assert.equal(parseLengthInput('-5', 'metric'), null);
  assert.equal(formatLengthInput(30 * METERS_PER_FOOT, 'metric'), '9.1');
});

test('imperial is the default and conversions are consistent', () => {
  saveMeasurementSystem('imperial');
  assert.equal(DEFAULT_MEASUREMENT_SYSTEM, 'imperial');
  assert.equal(getMeasurementSystem(), 'imperial');
  assert.equal(getUnitLabel('imperial'), 'ft');
  assert.equal(getUnitLabel('metric'), 'm');
  assert.equal(fromMeters(30 * METERS_PER_FOOT, 'imperial'), 30);
  assert.equal(formatLength(55 * METERS_PER_FOOT, 'imperial'), '55.0 ft');
  assert.equal(formatLength(10, 'metric'), '10.0 m');
  assert.equal(toMeters(10, 'imperial'), 3.048);
  assert.equal(formatLengthValue(3.048, 'imperial'), '10.0');
  assert.equal(convertDisplayLength(10, 'imperial', 'metric'), 3);
  assert.equal(typeof useMeasurementSystem, 'function');
});

test('default length rules are stored in meters with familiar imperial values', () => {
  assert.equal(
    formatLengthValue(DEFAULT_LENGTH_ESTIMATE_SETTINGS.sameLocationMeters, 'imperial', 1),
    '6.0'
  );
  assert.equal(
    formatLengthValue(DEFAULT_LENGTH_ESTIMATE_SETTINGS.endpointLoopMeters, 'imperial', 1),
    '5.0'
  );
  assert.equal(
    formatLengthValue(
      DEFAULT_LENGTH_ESTIMATE_SETTINGS.roundingIncrementMeters,
      'imperial',
      1
    ),
    '5.0'
  );
  assert.equal(DEFAULT_LENGTH_ESTIMATE_SETTINGS.slackPercent, 10);
});
