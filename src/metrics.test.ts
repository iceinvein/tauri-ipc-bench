import { test, expect } from "bun:test";
import { percentile, median } from "./metrics";

test("percentile picks the nearest-rank value", () => {
  const xs = [10, 20, 30, 40, 50];
  expect(median(xs)).toBe(30);
  expect(percentile(xs, 95)).toBe(50);
  expect(percentile(xs, 0)).toBe(10);
});

test("percentile handles a single value and unsorted input", () => {
  expect(percentile([42], 95)).toBe(42);
  expect(median([3, 1, 2])).toBe(2);
});

test("percentile of empty array is NaN", () => {
  expect(Number.isNaN(percentile([], 50))).toBe(true);
});
