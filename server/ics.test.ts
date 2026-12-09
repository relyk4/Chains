import { describe, expect, test } from "bun:test";
import { parseIcs, prop, unfold } from "./ics";
import { CAL_DEFAULTS, keep } from "./calimport";

const cal = (...events: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR"].join("\r\n");
const ev = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
const NY = { tz: "America/New_York", from: "2027-01-01", to: "2027-12-31" };
const parse = (text: string, o = NY) => parseIcs(text, o);

describe("content lines", () => {
  test("folded lines are joined, with either a space or a tab", () => {
    expect(unfold("SUMMARY:Out of\r\n  office\r\n\t again\r\nUID:1")).toEqual(["SUMMARY:Out of office again", "UID:1"]);
  });
  test("quoted parameter values may hold colons and semicolons", () => {
    expect(prop('DTSTART;TZID="America/New_York";X-A="a:b;c":20270105T090000')).toEqual(
      { name: "DTSTART", params: { TZID: "America/New_York", "X-A": "a:b;c" }, value: "20270105T090000" });
    expect(prop("no colon here")).toBeNull();
  });
  test("a folded, escaped SUMMARY reads as one line of plain text", () => {
    const r = parse(cal(ev("UID:a", "DTSTART;VALUE=DATE:20270105", "SUMMARY:PTO\\, sk\r\n iing \\; back Mon\\nreally")));
    expect(r.events[0]!.summary).toBe("PTO, skiing ; back Mon\nreally");
  });
  test("anything that isn't a calendar throws", () => {
    expect(() => parse("<html>Sign in</html>")).toThrow();
  });
});

describe("dates and times", () => {
  test("an all-day event's DTEND is the day after its last", () => {
    const r = parse(cal(ev("UID:a", "SUMMARY:Vacation", "DTSTART;VALUE=DATE:20270105", "DTEND;VALUE=DATE:20270108")));
    expect(r.events).toEqual([{ uid: "a", summary: "Vacation", start: "2027-01-05", end: "2027-01-07", allDay: true, free: false }]);
  });
  test("an all-day event with no DTEND is one day; DURATION counts days", () => {
    const r = parse(cal(ev("UID:a", "DTSTART;VALUE=DATE:20270105"), ev("UID:b", "DTSTART;VALUE=DATE:20270110", "DURATION:P3D")));
    expect(r.events.map(e => [e.start, e.end])).toEqual([["2027-01-05", "2027-01-05"], ["2027-01-10", "2027-01-12"]]);
  });
  test("UTC times land in the server's zone, with times on a one-day event", () => {
    const r = parse(cal(ev("UID:a", "DTSTART:20270105T140000Z", "DTEND:20270105T160000Z")));
    expect(r.events[0]).toMatchObject({ start: "2027-01-05", end: "2027-01-05", allDay: false, from: "09:00", to: "11:00" });
  });
  test("a TZID time is read in that zone; a Windows zone name too", () => {
    const r = parse(cal(
      ev("UID:a", "DTSTART;TZID=Europe/London:20270105T090000", "DTEND;TZID=Europe/London:20270105T100000"),
      ev("UID:b", "DTSTART;TZID=Pacific Standard Time:20270105T090000", "DTEND;TZID=Pacific Standard Time:20270105T100000")));
    expect(r.events.map(e => [e.from, e.to])).toEqual([["04:00", "05:00"], ["12:00", "13:00"]]);
    expect(r.warnings).toEqual([]);
  });
  test("an unknown TZID is read in the server's zone, with a warning", () => {
    const r = parse(cal(ev("UID:a", "DTSTART;TZID=Mars/Olympus:20270105T090000", "DTEND;TZID=Mars/Olympus:20270105T100000")));
    expect(r.events[0]).toMatchObject({ from: "09:00", to: "10:00" });
    expect(r.warnings[0]).toContain("Mars/Olympus");
  });
  test("a floating time is the server's; an event across days has no times; an end at midnight is the day before", () => {
    const r = parse(cal(
      ev("UID:a", "DTSTART:20270105T090000", "DTEND:20270107T120000"),
      ev("UID:b", "DTSTART:20270110T000000", "DTEND:20270112T000000")));
    expect(r.events.map(e => [e.start, e.end, e.from ?? null])).toEqual([["2027-01-05", "2027-01-07", null], ["2027-01-10", "2027-01-11", null]]);
  });
  test("an end before its start skips the event with a warning", () => {
    const r = parse(cal(ev("UID:a", "SUMMARY:Bad", "DTSTART;VALUE=DATE:20270110", "DTEND;VALUE=DATE:20270105")));
    expect(r.events).toEqual([]);
    expect(r.warnings[0]).toContain('"Bad"');
  });
});

describe("status, free time and alarms", () => {
  test("free time is flagged, cancelled events dropped, and an alarm's own lines ignored", () => {
    const r = parse(cal(
      ev("UID:a", "DTSTART;VALUE=DATE:20270105", "TRANSP:TRANSPARENT", "BEGIN:VALARM", "TRIGGER:-PT15M", "SUMMARY:Alarm", "END:VALARM", "SUMMARY:OOO"),
      ev("UID:b", "DTSTART;VALUE=DATE:20270106", "STATUS:CANCELLED", "SUMMARY:OOO")));
    expect(r.events).toEqual([{ uid: "a", summary: "OOO", start: "2027-01-05", end: "2027-01-05", allDay: true, free: true }]);
  });
  test("only events touching the window come back", () => {
    const r = parse(cal(ev("UID:old", "DTSTART;VALUE=DATE:20261230", "DTEND;VALUE=DATE:20270102"), ev("UID:gone", "DTSTART;VALUE=DATE:20261201")),
      { ...NY, from: "2027-01-01" });
    expect(r.events.map(e => e.uid)).toEqual(["old"]);
  });
});

describe("repeats", () => {
  const days = (text: string, o = NY) => parse(text, o).events.map(e => e.start);
  test("DAILY with COUNT and INTERVAL", () => {
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3")))).toEqual(["2027-01-04", "2027-01-06", "2027-01-08"]);
  });
  test("each occurrence gets its own UID", () => {
    expect(parse(cal(ev("UID:a", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=DAILY;COUNT=2"))).events.map(e => e.uid)).toEqual(["a/2027-01-04", "a/2027-01-05"]);
  });
  test("WEEKLY with UNTIL as a date and as a UTC time", () => {
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=WEEKLY;UNTIL=20270118")))).toEqual(["2027-01-04", "2027-01-11", "2027-01-18"]);
    // 9 AM New York is 14:00 UTC: an UNTIL of 13:00 UTC on the 18th leaves the 18th out.
    expect(days(cal(ev("UID:a", "DTSTART;TZID=America/New_York:20270104T090000", "DTEND;TZID=America/New_York:20270104T100000",
      "RRULE:FREQ=WEEKLY;UNTIL=20270118T130000Z")))).toEqual(["2027-01-04", "2027-01-11"]);
  });
  test("WEEKLY with several BYDAY days, counted from DTSTART", () => {
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:20270106", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=4;WKST=MO"))))
      .toEqual(["2027-01-06", "2027-01-08", "2027-01-11", "2027-01-13"]);
  });
  test("EXDATE removes occurrences, as dates, local times and UTC times", () => {
    expect(days(cal(ev("UID:a", "DTSTART;TZID=America/New_York:20270104T090000", "DTEND;TZID=America/New_York:20270104T100000",
      "RRULE:FREQ=DAILY;COUNT=5", "EXDATE;TZID=America/New_York:20270105T090000,20270106T090000", "EXDATE:20270107T140000Z"))))
      .toEqual(["2027-01-04", "2027-01-08"]);
  });
  test("a moved occurrence (RECURRENCE-ID) replaces the original; a cancelled one just goes", () => {
    const r = parse(cal(
      ev("UID:a", "SUMMARY:PTO", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=DAILY;COUNT=3"),
      ev("UID:a", "SUMMARY:PTO moved", "RECURRENCE-ID;VALUE=DATE:20270105", "DTSTART;VALUE=DATE:20270110"),
      ev("UID:a", "RECURRENCE-ID;VALUE=DATE:20270106", "DTSTART;VALUE=DATE:20270106", "STATUS:CANCELLED")));
    expect(r.events.map(e => [e.uid, e.start, e.summary])).toEqual([["a/2027-01-04", "2027-01-04", "PTO"], ["a/2027-01-05", "2027-01-10", "PTO moved"]]);
  });
  test("an open-ended repeat stops at the window's end", () => {
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:20271201", "RRULE:FREQ=WEEKLY")), { ...NY, to: "2027-12-20" })).toEqual(["2027-12-01", "2027-12-08", "2027-12-15"]);
  });
  test("rules it doesn't read skip the event with a warning; the rest still come in", () => {
    const r = parse(cal(
      ev("UID:a", "SUMMARY:Monthly OOO", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=MONTHLY;COUNT=3"),
      ev("UID:b", "SUMMARY:Odd", "DTSTART;VALUE=DATE:20270104", "RRULE:FREQ=WEEKLY;BYDAY=1MO"),
      ev("UID:c", "SUMMARY:Plain", "DTSTART;VALUE=DATE:20270104")));
    expect(r.events.map(e => e.uid)).toEqual(["c"]);
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings[0]).toContain('"Monthly OOO"');
  });
});

describe("long and old events", () => {
  test("an event that runs for years is clipped to the window", () => {
    const r = parse(cal(ev("UID:a", "DTSTART;VALUE=DATE:20200101", "DTEND;VALUE=DATE:99991231")));
    expect(r.events).toEqual([{ uid: "a", summary: "", start: "2027-01-01", end: "2027-12-31", allDay: true, free: false }]);
  });
  test("a repeat that began long ago still has its occurrences in the window", () => {
    const days = (text: string) => parse(text, { ...NY, from: "2027-01-04", to: "2027-01-10" }).events.map(e => e.start);
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:19900101", "RRULE:FREQ=DAILY;INTERVAL=3")))).toEqual(["2027-01-05", "2027-01-08"]);
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:19900101", "RRULE:FREQ=WEEKLY;BYDAY=TU,TH")))).toEqual(["2027-01-05", "2027-01-07"]);
    // COUNT still counts the occurrences before the window.
    expect(days(cal(ev("UID:a", "DTSTART;VALUE=DATE:19900101", "RRULE:FREQ=DAILY;COUNT=100")))).toEqual([]);
  });
});

describe("filters", () => {
  const e = (summary: string, more: Partial<{ allDay: boolean; free: boolean }> = {}) => ({ uid: "x", summary, start: "2027-01-05", end: "2027-01-05", allDay: true, free: false, ...more });
  test("keywords match whole words, any case", () => {
    expect(keep(e("pto Friday"), CAL_DEFAULTS)).toBe(true);
    expect(keep(e("Out of Office"), CAL_DEFAULTS)).toBe(true);
    expect(keep(e("New laptop"), CAL_DEFAULTS)).toBe(false);
    expect(keep(e("Team lunch"), CAL_DEFAULTS)).toBe(false);
  });
  test("all-day only, free time and empty keywords", () => {
    expect(keep(e("PTO", { allDay: false }), { ...CAL_DEFAULTS, all_day_only: true })).toBe(false);
    expect(keep(e("PTO", { free: true }), { ...CAL_DEFAULTS, include_free: false })).toBe(false);
    expect(keep(e("Anything"), { ...CAL_DEFAULTS, keywords: "" })).toBe(true);
  });
});
