import { expect, test } from "bun:test";
import { nameKey, readUnanet } from "./unanet";

const REPORT = [
  "People Accrual Summary",
  "Date Range: 1/1/2026 - 12/22/2026,Beginning Balance calculated as of: 12/31/2025",
  "Person Organization: Platform",
  "Accrual Plan: 160 PTO Plan (Semi-Monthly)",
  "PERSON,BUS WEEK HOURS,HIRE DATE,BEGINNING BALANCE,ACCRUED,TOTAL BALANCE,USED,AVAILABLE",
  '"Rivera, José (JRIVERA)",40.00,7/13/2026,0.00,68.00,68.00,0.00,68.00',
  '"Okafor, Ada (AOKAFOR)",40.00,6/5/2023,233.01,0.33,233.34,22.00,"1,211.34"',
  '"Short, Sam (SSHORT)",40.00,,10.00,0.00,10.00,26.00,-16.00',
  "Totals for 160 PTO Plan (Semi-Monthly):,,,243.01,68.33,311.34,48.00,263.34",
  "Grand Totals:,,,243.01,68.33,311.34,48.00,263.34",
].join("\r\n");

test("reads the people, their available hours and the report's end date", () => {
  expect(readUnanet(REPORT)).toEqual({ day: "2026-12-22", rows: [
    { name: "Rivera, José (JRIVERA)", key: "jose rivera", hours: 68, hire: "2026-07-13" },
    { name: "Okafor, Ada (AOKAFOR)", key: "ada okafor", hours: 1211.34, hire: "2023-06-05" },
    { name: "Short, Sam (SSHORT)", key: "sam short", hours: -16, hire: null },
  ] });
});

test("reads Unanet's CSV export, which names its columns in full and has no date", () => {
  const csv = ["Person Organization,Accrual Plan,Person,Bus Week Hours,Hire Date,Beginning Balance,Period Hours Accrued,Period Hours Total Balance,Period Hours Used,Period Hours Available",
    'Platform,160 PTO Plan (Semi-Monthly),"Rivera, José (JRIVERA)",40.00,7/13/2026,0.00,68.00,68.00,0.00,68.00',
    'Platform,160 PTO Plan (Semi-Monthly),"Okafor, Ada (AOKAFOR)",40.00,6/5/2023,233.01,0.33,233.34,22.00,211.34', ""].join("\n");
  expect(readUnanet(csv)).toEqual({ day: null, rows: [
    { name: "Rivera, José (JRIVERA)", key: "jose rivera", hours: 68, hire: "2026-07-13" }, { name: "Okafor, Ada (AOKAFOR)", key: "ada okafor", hours: 211.34, hire: "2023-06-05" }] });
});

test("a file without the date range, or that isn't the report, says so", () => {
  expect(readUnanet('Person,Available\n"Okafor, Ada",12.5')).toEqual({ day: null, rows: [{ name: "Okafor, Ada", key: "ada okafor", hours: 12.5, hire: null }] });
  expect(readUnanet("Summary,Status\nTask,done")).toContain("People Accrual Summary");
  expect(readUnanet("PERSON,AVAILABLE\nTotals:,5")).toContain("no people");
});

test("names compare whatever their order, case and accents", () => {
  expect([nameKey("Rivera, José (JRIVERA)"), nameKey("jose  RIVERA"), nameKey("O'Neil, Mary-Jane")]).toEqual(["jose rivera", "jose rivera", "mary jane o neil"]);
});
