import { describe, expect, test } from "bun:test";
import { addMonths, badDays, entryDays, fullDay, hoursOf, monthsOff, offIn, shiftDays, shortSpan, tally, timeMin, workingDays, type DaySpec } from "./timeoff";

const H = new Set(["2027-01-18"]); // MLK Day
const types = (ds: DaySpec[]) => ds.map(d => `${d.day.slice(8)}${d.type[0]}`).join(" ");

describe("time off types per day", () => {
  test("times are quarter hours, from before to", () => {
    expect([timeMin("13:30"), timeMin("00:00"), timeMin("24:00")]).toEqual([810, 0, 1440]);
    expect([timeMin("13:10"), timeMin("24:15"), timeMin("9:00"), timeMin(900)]).toEqual([null, null, null, null]);
    expect([hoursOf("13:00", "15:30"), shortSpan("13:00", "15:30"), shortSpan("09:00", "10:00"), shortSpan("10:00", "12:00")]).toEqual([2.5, "1–3:30", "9–10", "10–12"]);
    expect([fullDay("09:00", "17:00"), fullDay("08:00", "17:30"), fullDay("09:15", "17:00")]).toEqual([true, true, false]);
  });

  test("an entry's working days skip weekends and holidays", () => {
    expect(workingDays("2027-01-14", "2027-01-20", H)).toEqual(["2027-01-14", "2027-01-15", "2027-01-19", "2027-01-20"]);
  });

  test("an entry saved before types is the legacy type on every working day", () => {
    expect(types(entryDays("2027-01-14", "2027-01-20", null, "pto", H))).toBe("14p 15p 19p 20p");
    expect(types(entryDays("2027-01-14", "2027-01-15", null, "holiday", H))).toBe("14h 15h");
  });

  test("a day not stored takes the nearest stored day's type and times, the earlier on a tie", () => {
    const stored: DaySpec[] = [{ day: "2027-01-14", type: "ooo", from: "13:00", to: "14:00" }, { day: "2027-01-20", type: "holiday" }];
    const ds = entryDays("2027-01-13", "2027-01-22", stored, "pto", H);
    expect(types(ds)).toBe("13o 14o 15o 19h 20h 21h 22h");
    expect(ds[0]).toEqual({ day: "2027-01-13", type: "ooo", from: "13:00", to: "14:00" });
    // Wed Jan 13 is as far from Mon Jan 11 as from Fri Jan 15: the earlier wins.
    expect(types(entryDays("2027-01-11", "2027-01-15", [{ day: "2027-01-11", type: "pto" }, { day: "2027-01-15", type: "holiday" }], "pto", new Set()))).toBe("11p 12p 13p 14h 15h");
    expect(types(entryDays("2027-01-14", "2027-01-20", [stored[0]!, { day: "2027-01-20", type: "pto" }], "pto", new Set()))).toBe("14o 15o 18p 19p 20p");
  });

  test("moving keeps each day's type; days landing on a weekend drop out", () => {
    const ds = entryDays("2027-01-14", "2027-01-15", [{ day: "2027-01-14", type: "pto" }, { day: "2027-01-15", type: "holiday" }], "pto", H);
    expect(types(entryDays("2027-01-21", "2027-01-22", shiftDays(ds, 7), "pto", H))).toBe("21p 22h");
    expect(types(entryDays("2027-01-15", "2027-01-16", shiftDays(ds, 1), "pto", H))).toBe("15p");
  });

  test("the tally counts whole days and OOO hours", () => {
    expect(tally([{ day: "a", type: "pto" }, { day: "b", type: "holiday" }, { day: "c", type: "ooo", from: "09:00", to: "11:30" }, { day: "d", type: "pto" }]))
      .toEqual({ pto: 2, holiday: 1, oooHours: 2.5 });
  });

  test("days off by month: halves as 0.5, part-day OOO listed but not counted, booked after today, federal never booked", () => {
    const days: DaySpec[] = [{ day: "2027-01-14", type: "pto" }, { day: "2027-01-15", type: "pto", half: "am" }, { day: "2027-01-20", type: "holiday" },
      { day: "2027-01-21", type: "ooo", from: "13:00", to: "15:00" }, { day: "2027-01-22", type: "pto" }, { day: "2026-12-31", type: "pto" }, { day: "2027-03-01", type: "holiday" }];
    const ms = monthsOff(2027, days, ["2027-01-18", "2027-12-24", "2026-12-25"], "2027-01-19");
    expect(ms[0]).toEqual({ pto: 2.5, holiday: 1, federal: 1, booked: 2, days: [{ day: "2027-01-14", type: "pto" }, { day: "2027-01-15", type: "pto", half: "am" },
      { day: "2027-01-18", type: "federal" }, { day: "2027-01-20", type: "holiday" }, { day: "2027-01-21", type: "ooo" }, { day: "2027-01-22", type: "pto" }] });
    expect([ms[2]!.holiday, ms[2]!.booked, ms[11]!.federal, ms[11]!.booked]).toEqual([1, 1, 1, 0]);
    expect([offIn(ms[0]!, true), offIn(ms[0]!, false)]).toEqual([4.5, 3.5]);
    expect(ms.filter(m => m.days.length).length).toBe(3);
    const team = addMonths([ms, monthsOff(2027, [{ day: "2027-01-04", type: "pto" }], [], "2027-01-19")]);
    expect([team.length, team[0]]).toEqual([12, { pto: 3.5, holiday: 1, federal: 1, booked: 2 }]);
  });

  test("bad days say why", () => {
    const work = ["2027-01-14"];
    expect(badDays([{ day: "2027-01-14", type: "ooo", from: "13:00", to: "14:00" }], work)).toBe("");
    expect(badDays("x", work)).toBe("days must be a list");
    expect(badDays([{ day: "2027-01-16", type: "pto" }], work)).toBe("2027-01-16 isn't a working day of this entry");
    expect(badDays([{ day: "2027-01-14", type: "ooo", from: "24:00", to: "24:00" }], work)).toBe("OOO needs a from and a to time, HH:MM in 15-minute steps");
    expect(badDays([{ day: "2027-01-14", type: "holiday", to: "10:00" }], work)).toBe("Holiday is a whole day, with no times");
  });
});
