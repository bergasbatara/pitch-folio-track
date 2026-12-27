import { it, expect } from "vitest";
import { parseRows } from "./DataTransfer";
import { canVisit, landing } from "./roles";
it("routes each role to an accessible page", () => {
  for (const role of [
    "warehouse",
    "cashier",
    "sales_admin",
    "owner",
    "accountant",
    "member",
    "unknown",
  ]) {
    expect(canVisit(role, landing(role))).toBe(true);
    expect(canVisit(role, "/impor-data")).toBe(role === "owner");
  }
  expect(canVisit("warehouse", "/sales")).toBe(false);
  expect(canVisit("cashier", "/purchases")).toBe(false);
});
it("preserves leading zeroes and fills missing trailing cells", () => {
  expect(
    parseRows([["Code", "name"], [], [" 001 "]], ["code", "name"]),
  ).toEqual([["001", ""]]);
});
it("rejects mismatched headers, extra cells and oversized batches", () => {
  for (const rows of [
    [["wrong"], ["x"]],
    [["code"], ["a", "b"]],
    [["code"], ...Array(251).fill(["x"])],
  ])
    expect(() => parseRows(rows, ["code"])).toThrow();
});
