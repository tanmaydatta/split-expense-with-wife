import {
	formatPeriod,
	isSoFar,
	periodRange,
	resolvePeriod,
} from "./period";

const now = new Date("2026-11-29T12:00:00.000Z");

it("derives UTC period ranges without local-time drift", () => {
	expect(periodRange("this_month", now)).toEqual({
		dateFrom: "2026-11-01",
		dateTo: "2026-11-29",
	});
	expect(periodRange("last_month", now)).toEqual({
		dateFrom: "2026-10-01",
		dateTo: "2026-10-31",
	});
	expect(periodRange("last_30", now)).toEqual({
		dateFrom: "2026-10-31",
		dateTo: "2026-11-29",
	});
});

it("resolves custom params and falls back on invalid values", () => {
	expect(
		resolvePeriod(
			new URLSearchParams({ dateFrom: "2026-10-01", dateTo: "2026-10-15" }),
			now,
		),
	).toEqual({
		preset: "custom",
		dateFrom: "2026-10-01",
		dateTo: "2026-10-15",
	});
	expect(
		resolvePeriod(
			new URLSearchParams({ preset: "custom", dateFrom: "2026-10-20", dateTo: "2026-10-01" }),
			now,
		),
	).toEqual({
		preset: "this_month",
		dateFrom: "2026-11-01",
		dateTo: "2026-11-29",
	});
});

it("labels so-far periods and formats the visible range", () => {
	expect(isSoFar("2026-11-29", now)).toBe(true);
	expect(isSoFar("2026-10-31", now)).toBe(false);
	expect(formatPeriod("2026-11-01", "2026-11-29")).toBe(
		"1 Nov 2026 – 29 Nov 2026",
	);
});