import { ulid } from "ulid";
import { formatSQLiteTime } from "../utils";

export class CategoryMergeError extends Error {
	constructor(
		public status: number,
		message: string,
	) {
		super(message);
	}
}
export class CategoryHistoryLimitError extends Error {}

export async function renameCategory(
	env: Env,
	groupId: string,
	actorId: string,
	id: string,
	name: string,
): Promise<boolean> {
	const now = formatSQLiteTime();
	const results = await env.DB.batch([
		env.DB.prepare(
			"UPDATE group_categories SET name=? WHERE id=? AND group_id=? AND archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM group_categories c WHERE c.group_id=? AND c.id<>? AND c.archived_at IS NULL AND lower(c.name)=lower(?))",
		).bind(name, id, groupId, groupId, id, name),
		env.DB.prepare(
			"INSERT INTO category_audit(id,group_id,action,source_id,target_id,actor_id,created_at,payload) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM group_categories WHERE id=? AND group_id=? AND name=? AND archived_at IS NULL)",
		).bind(
			`ca_${ulid()}`,
			groupId,
			"rename",
			id,
			id,
			actorId,
			now,
			JSON.stringify({ name }),
			id,
			groupId,
			name,
		),
	]);
	return Number(results[0]?.meta.changes) > 0;
}

export async function mergeCategory(
	env: Env,
	groupId: string,
	actorId: string,
	sourceId: string,
	targetId: string,
): Promise<{ recordCategories: number; rules: number }> {
	if (sourceId === targetId)
		throw new CategoryMergeError(409, "Choose a different category to merge into");
	const categories = await env.DB.prepare(
		"SELECT id,name,archived_at,exclude_from_insights FROM group_categories WHERE group_id=? AND id IN (?,?)",
	)
		.bind(groupId, sourceId, targetId)
		.all<{
			id: string;
			name: string;
			archived_at: string | null;
			exclude_from_insights: number;
		}>();
	const source = categories.results.find((category) => category.id === sourceId);
	const target = categories.results.find((category) => category.id === targetId);
	if (!source || !target)
		throw new CategoryMergeError(404, "Category not found in this group");
	if (source.archived_at)
		throw new CategoryMergeError(409, "This category is already archived");
	if (target.archived_at)
		throw new CategoryMergeError(409, "Cannot merge into an archived category");
	const now = formatSQLiteTime();
	const [records, rules] = await Promise.all([
		env.DB.prepare(
			"SELECT count(*) AS count FROM record_categories WHERE group_id=? AND category_id=?",
		)
			.bind(groupId, sourceId)
			.first<{ count: number }>(),
		env.DB.prepare(
			"SELECT count(*) AS count FROM category_rules WHERE group_id=? AND category_id=?",
		)
			.bind(groupId, sourceId)
			.first<{ count: number }>(),
	]);
	const payload = {
		sourceName: source.name,
		targetName: target.name,
		recordCategories: records?.count ?? 0,
		rules: rules?.count ?? 0,
		excludeFromInsights: target.exclude_from_insights
			? "target"
			: source.exclude_from_insights
				? "source"
				: "none",
	};
	await env.DB.batch([
		env.DB.prepare(
			"UPDATE record_categories SET category_id=?,source='manual',review_state='trusted',confidence=NULL,reviewed_at=?,version=version+1,mutation_id=NULL WHERE group_id=? AND category_id=?",
		).bind(targetId, now, groupId, sourceId),
		env.DB.prepare(
			"UPDATE group_categories SET exclude_from_insights=MAX(exclude_from_insights,?) WHERE id=? AND group_id=?",
		).bind(Number(source.exclude_from_insights), targetId, groupId),
		env.DB.prepare(
			"UPDATE category_rules SET category_id=? WHERE group_id=? AND category_id=?",
		).bind(targetId, groupId, sourceId),
		env.DB.prepare(
			"UPDATE group_categories SET archived_at=? WHERE id=? AND group_id=?",
		).bind(now, sourceId, groupId),
		env.DB.prepare(
			"INSERT INTO category_audit(id,group_id,action,source_id,target_id,actor_id,created_at,payload) VALUES(?,?,?,?,?,?,?,?)",
		).bind(
			`ca_${ulid()}`,
			groupId,
			"merge",
			sourceId,
			targetId,
			actorId,
			now,
			JSON.stringify(payload),
		),
	]);
	return { recordCategories: payload.recordCategories, rules: payload.rules };
}

const HISTORY_RANGE = `(
	(t.transaction_id IS NOT NULL AND substr(t.created_at,1,10) BETWEEN ? AND ?)
	OR (g.id IS NOT NULL AND substr(b.added_time,1,10) BETWEEN ? AND ?)
)`;
const HISTORY_JOINS = `FROM record_categories rc
	LEFT JOIN transactions t ON rc.record_kind='expense' AND t.transaction_id=rc.record_id AND t.group_id=rc.group_id AND t.deleted IS NULL
	LEFT JOIN budget_entries b ON rc.record_kind='budget' AND b.budget_entry_id=rc.record_id AND b.deleted IS NULL
	LEFT JOIN group_budgets g ON g.id=b.budget_id AND g.group_id=rc.group_id AND g.deleted IS NULL
	WHERE rc.group_id=? AND (rc.source='ai' OR (rc.category_id IS NULL AND rc.source IN ('ai','provider','uncategorised','rule'))) AND ${HISTORY_RANGE}`;

export async function reviewCategoryHistory(
	env: Env,
	groupId: string,
	dateFrom: string,
	dateTo: string,
	limit: number,
): Promise<{ flagged: number }> {
	const args = [groupId, dateFrom, dateTo, dateFrom, dateTo] as const;
	const count =
		(
			await env.DB.prepare(`SELECT count(*) AS count ${HISTORY_JOINS}`)
				.bind(...args)
				.first<{ count: number }>()
		)?.count ?? 0;
	if (count > limit)
		throw new CategoryHistoryLimitError(
			`This range has ${count} entries; narrow it to at most ${limit}`,
		);
	if (count) {
		await env.DB.prepare(
			`WITH flagged(kind,id) AS (SELECT rc.record_kind,rc.record_id ${HISTORY_JOINS})
			 UPDATE record_categories SET review_state='needs_review',reviewed_at=NULL
			 WHERE group_id=? AND (source='ai' OR (category_id IS NULL AND source IN ('ai','provider','uncategorised','rule')))
			 AND EXISTS(SELECT 1 FROM flagged f WHERE f.kind=record_categories.record_kind AND f.id=record_categories.record_id)`,
		)
			.bind(...args, groupId)
			.run();
	}
	return { flagged: count };
}
