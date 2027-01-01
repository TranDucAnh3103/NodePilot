import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bytesToMb,
  fmtBytes,
  parseByteSize,
  parseIoPair,
  parsePercent,
  summarizeValues,
} from "./telemetry.ts";

test("parsePercent parses Docker CPU/memory percentages and handles invalid inputs", () => {
  assert.equal(parsePercent("0.45%"), 0.45);
  assert.equal(parsePercent("123.4%"), 123.4);
  assert.equal(parsePercent(" 12.0% "), 12);
  assert.equal(parsePercent("0.00%"), 0);
  assert.equal(parsePercent(""), 0);
  assert.equal(parsePercent(undefined), 0);
  assert.equal(parsePercent("N/A"), 0);
  assert.equal(parsePercent("-5%"), 0);
});

test("parseByteSize supports both SI and IEC units", () => {
  assert.equal(parseByteSize("0B"), 0);
  assert.equal(parseByteSize("512 B"), 512);
  assert.equal(parseByteSize("2kB"), 2_000);
  assert.equal(parseByteSize("1.5MB"), 1_500_000);
  assert.equal(parseByteSize("2GB"), 2_000_000_000);
  assert.equal(parseByteSize("1KiB"), 1_024);
  assert.equal(parseByteSize("10MiB"), 10 * 1_024 * 1_024);
  assert.equal(parseByteSize("1.5GiB"), 1.5 * 1_024 * 1_024 * 1_024);
  assert.equal(parseByteSize("bad"), 0);
  assert.equal(parseByteSize(undefined), 0);
});

test("parseIoPair splits Docker stats pairs accurately", () => {
  const mem = parseIoPair("12.5MiB / 6.77GiB");
  assert.equal(mem.left, 12.5 * 1_024 * 1_024);
  assert.equal(mem.right, 6.77 * 1_024 * 1_024 * 1_024);

  const net = parseIoPair("14.2kB / 2.1MB");
  assert.equal(net.left, 14_200);
  assert.equal(net.right, 2_100_000);

  const single = parseIoPair("100B");
  assert.equal(single.left, 100);
  assert.equal(single.right, 0);

  assert.deepEqual(parseIoPair(""), { left: 0, right: 0 });
});

test("bytesToMb and fmtBytes format human-readable output", () => {
  assert.equal(bytesToMb(5 * 1_024 * 1_024), 5);
  assert.equal(bytesToMb(0), 0);
  assert.equal(fmtBytes(0), "0 B");
  assert.equal(fmtBytes(512), "512 B");
  assert.equal(fmtBytes(15 * 1_024), "15.0 KB");
  assert.equal(fmtBytes(250 * 1_024 * 1_024), "250 MB");
  assert.equal(fmtBytes(2.5 * 1_024 ** 3), "2.5 GB");
});

test("summarizeValues calculates min, avg, max, and latest", () => {
  assert.equal(summarizeValues([]), null);
  assert.equal(summarizeValues([Number.NaN, Number.POSITIVE_INFINITY]), null);
  assert.deepEqual(summarizeValues([10, 20, 30, 20]), {
    min: 10,
    avg: 20,
    max: 30,
    latest: 20,
  });
});
