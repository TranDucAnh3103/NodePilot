// Pure telemetry parsing and formatting utilities for NodePilot's native
// Monitoring module. Keep free of `@/` imports so `node --test` can load
// this module directly without a bundler.

const UNIT_MULTIPLIERS: Record<string, number> = {
  b: 1,
  kb: 1_000,
  mb: 1_000 ** 2,
  gb: 1_000 ** 3,
  tb: 1_000 ** 4,
  pb: 1_000 ** 5,
  kib: 1_024,
  mib: 1_024 ** 2,
  gib: 1_024 ** 3,
  tib: 1_024 ** 4,
  pib: 1_024 ** 5,
};

/** Parses percentage strings like `"0.45%"` or `"123.4%"` into a finite number. */
export function parsePercent(raw?: string): number {
  if (!raw) return 0;
  const cleaned = raw.trim().replace(/%$/, "").replace(/,/g, "");
  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

/** Parses SI (`kB`, `MB`, `GB`) and IEC (`KiB`, `MiB`, `GiB`) size strings into bytes. */
export function parseByteSize(raw?: string): number {
  if (!raw) return 0;
  const match = raw.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z]+)?$/);
  if (!match) return 0;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value < 0) return 0;
  const unit = (match[2] ?? "b").toLowerCase();
  const multiplier = UNIT_MULTIPLIERS[unit];
  return multiplier ? value * multiplier : 0;
}

/** Parses Docker stats pair strings like `"12.5MiB / 6.77GiB"` or `"14.2kB / 2.1MB"`. */
export function parseIoPair(raw?: string): { left: number; right: number } {
  if (!raw) return { left: 0, right: 0 };
  const parts = raw.split("/");
  if (parts.length < 2) {
    return { left: parseByteSize(parts[0]), right: 0 };
  }
  return {
    left: parseByteSize(parts[0]),
    right: parseByteSize(parts[1]),
  };
}

/** Converts bytes to MiB. */
export function bytesToMb(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return bytes / (1_024 * 1_024);
}

/** Formats bytes using compact human-readable binary units. */
export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1_024 && idx < units.length - 1) {
    value /= 1_024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export interface SeriesSummary {
  min: number;
  avg: number;
  max: number;
  latest: number;
}

/** Computes min, avg, max, and latest for a series of finite numbers. */
export function summarizeValues(values: number[]): SeriesSummary | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return null;
  let min = finite[0];
  let max = finite[0];
  let sum = 0;
  for (const v of finite) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return {
    min,
    avg: sum / finite.length,
    max,
    latest: finite[finite.length - 1],
  };
}
