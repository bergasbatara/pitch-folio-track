import { it, expect } from "vitest";
import { project, margin } from "./model";
const history = [10, 11, 12].map((m, i) => ({
  month: "2025-" + m,
  active: true,
  revenue: 90 + i * 10,
  expense: 60,
  profit: 30 + i * 10,
  cash: 0,
}));
it("compounds monthly growth from the mean across year boundaries", () => {
  expect(project(history, 10, 0, 3)[1]).toEqual({
    month: "2026-02",
    revenue: 121,
    expense: 60,
    profit: 61,
  });
  expect(project(history, 0, -100, 6)[5].profit).toBe(100);
});
it("rejects missing periods and invalid inputs", () => {
  expect(project(history.slice(1), 2, 1, 6)).toEqual([]);
  expect(project(history, Infinity, 1, 6)).toEqual([]);
  expect(
    project(
      history.map((p) => ({ ...p, active: false })),
      2,
      1,
      6,
    ),
  ).toEqual([]);
  expect(margin({ ...history[0], revenue: 0 })).toBeNull();
});
