import { useQuery } from "@tanstack/react-query";
import { useSelector } from "react-redux";
import type {
	ReduxState,
	SpendingReportRequest,
} from "split-expense-shared-types";
import { typedApi } from "@/utils/api";

/** Server state for the spending overview. One currency, one period. */
export function useSpendingReport(input: SpendingReportRequest, enabled = true) {
	const identity = useSelector(
		(state: ReduxState) =>
			`${state.value?.extra?.currentUser?.id ?? ""}:${state.value?.extra?.group?.groupid ?? ""}:${state.value?.session?.id ?? ""}`,
	);
	return useQuery({
		queryKey: ["spending-report", identity, input],
		enabled,
		staleTime: 60_000,
		retry: false,
		queryFn: () => typedApi.post("/spending_report", input),
	});
}
