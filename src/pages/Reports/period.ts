export type PeriodPreset = "this_month" | "last_month" | "last_30" | "custom";
export type SpendingView = "household" | "mine";

export const periodOptions: Array<[PeriodPreset, string]> = [
	["this_month", "This month"],
	["last_month", "Last month"],
	["last_30", "Last 30 days"],
	["custom", "Custom"],
];

const iso = (date: Date) => date.toISOString().slice(0, 10);
const parse = (value: string) => new Date(`${value}T00:00:00.000Z`);

export function todayUtc(now = new Date()): string {
	return iso(now);
}

export function periodRange(preset: PeriodPreset, now = new Date()) {
	const today = iso(now);
	if (preset === "last_month") {
		const first = new Date(
			Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
		);
		const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
		return { dateFrom: iso(first), dateTo: iso(last) };
	}
	if (preset === "last_30") {
		const start = new Date(now);
		start.setUTCDate(start.getUTCDate() - 29);
		return { dateFrom: iso(start), dateTo: today };
	}
	return {
		dateFrom: iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))),
		dateTo: today,
	};
}

function validDate(value: string | null): value is string {
	return (
		!!value &&
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(Date.parse(value)) &&
		iso(parse(value)) === value
	);
}

export function resolvePeriod(params: URLSearchParams, now = new Date()) {
	const requested = params.get("preset");
	const preset: PeriodPreset = periodOptions.some(
		([value]) => value === requested,
	)
		? (requested as PeriodPreset)
		: params.has("dateFrom") || params.has("dateTo")
			? "custom"
			: "this_month";
	const fallback = periodRange(
		preset === "custom" ? "this_month" : preset,
		now,
	);
	const rawFrom = params.get("dateFrom");
	const rawTo = params.get("dateTo");
	const dateFrom =
		preset === "custom" && validDate(rawFrom) ? rawFrom : fallback.dateFrom;
	const dateTo =
		preset === "custom" && validDate(rawTo) ? rawTo : fallback.dateTo;
	return dateFrom <= dateTo
		? { preset, dateFrom, dateTo }
		: { ...fallback, preset: "this_month" as const };
}

export function isSoFar(dateTo: string, now = new Date()): boolean {
	return dateTo >= todayUtc(now);
}

export function formatPeriod(dateFrom: string, dateTo: string): string {
	const format = new Intl.DateTimeFormat("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	});
	return dateFrom === dateTo
		? format.format(parse(dateFrom))
		: `${format.format(parse(dateFrom))} – ${format.format(parse(dateTo))}`;
}
