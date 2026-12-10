import assert from "node:assert/strict";
import test from "node:test";
import { deriveRentPeriods } from "../src/lib/income";
import { parseDateOnly } from "../src/lib/dates";

const baseTenancy = {
  startDate: parseDateOnly("2026-01-01"),
  endDate: parseDateOnly("2026-12-31"),
  endedOn: null,
  rentDueDay: 1,
  rentAmountCents: 95_000,
  status: "active",
};

test("an active assured periodic tenancy expects rent through the reporting year", () => {
  assert.equal(deriveRentPeriods(baseTenancy, 2026).length, 12);
});

test("an early-ended tenancy stops expecting rent after endedOn", () => {
  const periods = deriveRentPeriods(
    { ...baseTenancy, status: "ended", endedOn: parseDateOnly("2026-03-15") },
    2026
  );

  assert.deepEqual(
    periods.map((period) => period.period),
    ["2026-01-01", "2026-02-01", "2026-03-01"]
  );
  assert.equal(
    periods.reduce((total, period) => total + period.expectedCents, 0),
    285_000
  );
});

test("a tenancy cancelled before it starts creates no rent expectations", () => {
  const periods = deriveRentPeriods(
    {
      ...baseTenancy,
      startDate: parseDateOnly("2026-08-01"),
      status: "ended",
      endedOn: parseDateOnly("2026-07-19"),
    },
    2026
  );

  assert.deepEqual(periods, []);
});

test("rent history: each month expects the rent in force on its due date", () => {
  const tenancy = {
    ...baseTenancy,
    startDate: parseDateOnly("2026-07-01"),
    rentDueDay: 5,
    rentAmountCents: 105_000,
    rentChanges: [
      { effectiveFrom: parseDateOnly("2026-07-01"), rentAmountCents: 95_000 },
      { effectiveFrom: parseDateOnly("2026-08-01"), rentAmountCents: 105_000 },
    ],
  };
  const byPeriod = Object.fromEntries(
    deriveRentPeriods(tenancy, 2026).map((p) => [p.period, p.expectedCents])
  );
  assert.equal(byPeriod["2026-07-01"], 95_000);
  assert.equal(byPeriod["2026-08-01"], 105_000);
  assert.equal(byPeriod["2026-12-01"], 105_000);
});

test("rent history: a change effective mid-month applies from the next due date", () => {
  const tenancy = {
    ...baseTenancy,
    rentDueDay: 5,
    rentChanges: [{ effectiveFrom: parseDateOnly("2026-03-10"), rentAmountCents: 99_000 }],
  };
  const byPeriod = Object.fromEntries(
    deriveRentPeriods(tenancy, 2026).map((p) => [p.period, p.expectedCents])
  );
  assert.equal(byPeriod["2026-01-01"], 95_000, "before the first change: tenancy rent");
  assert.equal(byPeriod["2026-03-01"], 95_000, "due 5 Mar, change from 10 Mar");
  assert.equal(byPeriod["2026-04-01"], 99_000);
});

test("no rent history: every month uses the tenancy rent (unchanged behaviour)", () => {
  assert.ok(deriveRentPeriods(baseTenancy, 2026).every((p) => p.expectedCents === 95_000));
});
