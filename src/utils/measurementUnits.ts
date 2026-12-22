import { useSyncExternalStore } from 'react';
import { LengthEstimateSettings, MeasurementSystem } from '../types/cad';

export const MEASUREMENT_SYSTEM_STORAGE_KEY = 'schemav_measurement_system_v1';
export const DEFAULT_MEASUREMENT_SYSTEM: MeasurementSystem = 'imperial';

export const METERS_PER_FOOT = 0.3048;
export const FEET_PER_METER = 1 / METERS_PER_FOOT;

export const DEFAULT_SAME_LOCATION_FEET = 6;
export const DEFAULT_ENDPOINT_LOOP_FEET = 5;
export const DEFAULT_ROUNDING_INCREMENT_FEET = 5;
export const DEFAULT_SLACK_PERCENT = 10;

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Canonical storage values are always meters. Defaults are defined in feet. */
export const DEFAULT_LENGTH_ESTIMATE_SETTINGS: LengthEstimateSettings = {
  sameLocationMeters: DEFAULT_SAME_LOCATION_FEET * METERS_PER_FOOT,
  endpointLoopMeters: DEFAULT_ENDPOINT_LOOP_FEET * METERS_PER_FOOT,
  slackPercent: DEFAULT_SLACK_PERCENT,
  roundingIncrementMeters: DEFAULT_ROUNDING_INCREMENT_FEET * METERS_PER_FOOT,
};

/** Convert meters to the user's display unit (feet for imperial, meters for metric). */
export function fromMeters(meters: number, system: MeasurementSystem, decimals = 1): number {
  const value = system === 'imperial' ? meters * FEET_PER_METER : meters;
  return roundTo(value, decimals);
}

/** Convert a user-entered value to canonical meters, keeping millimeter precision. */
export function toMeters(value: number, system: MeasurementSystem): number {
  const meters = system === 'imperial' ? value * METERS_PER_FOOT : value;
  return roundTo(meters, 3);
}

export function getUnitLabel(system: MeasurementSystem): 'ft' | 'm' {
  return system === 'imperial' ? 'ft' : 'm';
}

export function getSystemLabel(system: MeasurementSystem): string {
  return system === 'imperial' ? 'Feet (Imperial)' : 'Meters (Metric)';
}

export function formatLengthValue(
  meters: number,
  system: MeasurementSystem,
  decimals = 1
): string {
  const value = fromMeters(meters, system, decimals);
  return value.toFixed(decimals);
}

export function formatLength(
  meters: number,
  system: MeasurementSystem,
  decimals = 1
): string {
  return `${formatLengthValue(meters, system, decimals)} ${getUnitLabel(system)}`;
}

/** Convert a value already shown in one display unit into the other display unit. */
export function convertDisplayLength(
  value: number,
  fromSystem: MeasurementSystem,
  toSystem: MeasurementSystem,
  decimals = 1
): number {
  if (fromSystem === toSystem) return roundTo(value, decimals);
  const meters = fromSystem === 'imperial' ? value * METERS_PER_FOOT : value;
  return fromMeters(meters, toSystem, decimals);
}

/** Format a length for an editable input (no unit suffix). */
export function formatLengthInput(
  meters: number | undefined,
  system: MeasurementSystem,
  decimals = 1,
  fixedDecimals = false
): string {
  if (meters === undefined || !Number.isFinite(meters)) return '';
  const display = fromMeters(meters, system, decimals);
  return fixedDecimals ? display.toFixed(decimals) : String(Number(display.toFixed(decimals)));
}

/** Parse an editable length input into canonical meters, or null when invalid. */
export function parseLengthInput(
  raw: string,
  system: MeasurementSystem,
  minMeters = 0,
  maxMeters = 100000
): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const meters = toMeters(parsed, system);
  return Math.min(maxMeters, Math.max(minMeters, meters));
}

export function formatOtherSystem(
  meters: number,
  currentSystem: MeasurementSystem,
  decimals = 1
): string {
  const other: MeasurementSystem = currentSystem === 'imperial' ? 'metric' : 'imperial';
  return formatLength(meters, other, decimals);
}

let cachedSystem: MeasurementSystem | null = null;
const listeners = new Set<() => void>();

function readStoredSystem(): MeasurementSystem {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_MEASUREMENT_SYSTEM;
  }
  try {
    const raw = window.localStorage.getItem(MEASUREMENT_SYSTEM_STORAGE_KEY);
    if (raw === 'metric') return 'metric';
    if (raw === 'imperial') return 'imperial';
  } catch {
    // Storage can be unavailable in private browsing or embedded views.
  }
  return DEFAULT_MEASUREMENT_SYSTEM;
}

/** Reads the app-wide saved unit system. Imperial (feet) is the default. */
export function getMeasurementSystem(): MeasurementSystem {
  if (cachedSystem === null) {
    cachedSystem = readStoredSystem();
  }
  return cachedSystem;
}

/** Updates the app-wide unit system and notifies every subscribed control. */
export function saveMeasurementSystem(system: MeasurementSystem): void {
  cachedSystem = system;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(MEASUREMENT_SYSTEM_STORAGE_KEY, system);
    } catch {
      // Keep the in-memory preference even when storage is unavailable.
    }
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook shared by every screen that displays or edits cable lengths. */
export function useMeasurementSystem(): [
  MeasurementSystem,
  (system: MeasurementSystem) => void
] {
  const system = useSyncExternalStore(
    subscribe,
    getMeasurementSystem,
    () => DEFAULT_MEASUREMENT_SYSTEM
  );
  return [system, saveMeasurementSystem];
}

/** Legacy helper: turns the global preference into the cable-level unit label. */
export function getCableLengthUnit(system: MeasurementSystem): 'feet' | 'meters' {
  return system === 'imperial' ? 'feet' : 'meters';
}
