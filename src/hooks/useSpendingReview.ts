import { useQuery } from "@tanstack/react-query";
import { useSelector } from "react-redux";
import type { ReduxState, SpendingReviewRequest } from "split-expense-shared-types";
import { typedApi } from "@/utils/api";

export function useSpendingReview(input: SpendingReviewRequest) {
	const identity = useSelector(
		(state: ReduxState) =>
			`${state.value?.extra?.currentUser?.id ?? ""}:${state.value?.extra?.group?.groupid ?? ""}:${state.value?.session?.id ?? ""}`,
	);
	return useQuery({
		queryKey: ["spending-review", identity, input],
		staleTime: 30_000,
		retry: false,
		queryFn: () => typedApi.post("/spending_review", input),
	});
}
