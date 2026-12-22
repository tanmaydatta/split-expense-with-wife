#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { chromium, selectors } from "playwright";
import {
	BACKEND_URL,
	FRONTEND_URL,
	ensureDir,
	parseArgs,
	readMeta,
	readSeedSecret,
	resolveRunId,
	runPaths,
	sleep,
} from "./lib.mjs";

selectors.setTestIdAttribute("data-test-id");

const DEFAULT_TIMEOUT = 15000;

function cookieHeader(cookies) {
	return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
}

async function seed(flags) {
	const runId = resolveRunId(flags);
	const meta = readMeta(runId);
	const paths = runPaths(runId);
	if (typeof flags.payload !== "string") {
		throw new Error("seed requires --payload <payload.json>");
	}
	const payload = JSON.parse(fs.readFileSync(flags.payload, "utf8"));
	const requestedAuth = payload.authenticate?.[0] ?? null;
	// Seed creates users with an empty firstName. Authenticate every seeded
	// user so this helper can set a non-empty firstName for all of them.
	payload.authenticate = Array.from(
		new Set([
			...(payload.authenticate ?? []),
			...(payload.users ?? []).map((user) => user.alias),
		]),
	);
	const secret = readSeedSecret();
	const response = await fetch(`${BACKEND_URL}/test/seed`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-E2E-Seed-Secret": secret,
		},
		body: JSON.stringify(payload),
	});
	if (!response.ok) {
		throw new Error(`seed failed: ${response.status} ${await response.text()}`);
	}
	const result = await response.json();
	fs.writeFileSync(paths.seedFile, `${JSON.stringify(result, null, 2)}\n`);

	const sessionAliases = Object.keys(result.sessions ?? {});
	for (const alias of sessionAliases) {
		const cookies = result.sessions[alias].cookies;
		const update = await fetch(`${BACKEND_URL}/auth/update-user`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Cookie: cookieHeader(cookies),
			},
			body: JSON.stringify({ firstName: alias }),
		});
		if (!update.ok) {
			throw new Error(
				`failed to set firstName for ${alias}: ${update.status} ${await update.text()}`,
			);
		}
	}

	if (flags["equal-default-share"]) {
		for (const group of payload.groups ?? []) {
			const authAlias = group.members.find((alias) =>
				sessionAliases.includes(alias),
			);
			if (!authAlias) {
				throw new Error(
					`--equal-default-share needs an authenticated member of group ${group.alias}`,
				);
			}
			const memberIds = group.members.map((alias) => result.ids.users[alias].id);
			const base = Math.floor((100 / memberIds.length) * 100) / 100;
			const defaultShare = {};
			memberIds.forEach((id, index) => {
				defaultShare[id] =
					index === memberIds.length - 1
						? Number((100 - base * (memberIds.length - 1)).toFixed(2))
						: base;
			});
			const metadataResponse = await fetch(
				`${BACKEND_URL}/.netlify/functions/group/metadata`,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Cookie: cookieHeader(result.sessions[authAlias].cookies),
					},
					body: JSON.stringify({
						groupid: result.ids.groups[group.alias].id,
						defaultShare,
					}),
				},
			);
			if (!metadataResponse.ok) {
				throw new Error(
					`failed to set default share for group ${group.alias}: ${metadataResponse.status} ${await metadataResponse.text()}`,
				);
			}
		}
	}

	const authAlias =
		typeof flags.auth === "string"
			? flags.auth
			: requestedAuth ?? sessionAliases[0];
	const session = authAlias ? result.sessions?.[authAlias] : null;
	const cookies = (session?.cookies ?? []).map((cookie) => ({
		name: cookie.name,
		value: cookie.value,
		url: BACKEND_URL,
		sameSite: cookie.sameSite,
		httpOnly: cookie.httpOnly,
		secure: cookie.secure,
		...(cookie.expires !== undefined ? { expires: cookie.expires } : {}),
	}));
	ensureDir(paths.runDir);
	fs.writeFileSync(
		paths.browserState,
		`${JSON.stringify({ cookies, url: null, viewport: { width: 1280, height: 900 } }, null, 2)}\n`,
	);
	const summary = {
		users: Object.keys(result.ids.users),
		groups: Object.keys(result.ids.groups),
		transactions: Object.keys(result.ids.transactions),
		budgetEntries: Object.keys(result.ids.budgetEntries),
		authenticatedAs: authAlias ?? null,
		seedFile: paths.seedFile,
	};
	console.log(JSON.stringify(summary, null, 2));
}

function locatorFor(page, step) {
	let locator;
	if (step.testId) locator = page.getByTestId(step.testId);
	else if (step.role)
		locator = page.getByRole(step.role, {
			name: step.name,
			exact: step.exact === true,
		});
	else if (step.label)
		locator = page.getByLabel(step.label, { exact: step.exact === true });
	else if (step.placeholder)
		locator = page.getByPlaceholder(step.placeholder, {
			exact: step.exact === true,
		});
	else if (step.text)
		locator = page.getByText(step.text, { exact: step.exact === true });
	else if (step.css) locator = page.locator(step.css);
	else {
		throw new Error(
			"Step needs a selector: testId, role+name, label, placeholder, text, or css",
		);
	}
	if (step.hasText) locator = locator.filter({ hasText: step.hasText });
	if (typeof step.nth === "number") return locator.nth(step.nth);
	return locator.first();
}

async function waitForText(page, locator, expected, timeout) {
	const started = Date.now();
	while (Date.now() - started < timeout) {
		const text = locator
			? await locator.textContent({ timeout: 1000 }).catch(() => null)
			: await page.locator("body").innerText().catch(() => "");
		if (text !== null && text !== undefined) {
			if (expected instanceof RegExp) {
				if (expected.test(text)) return;
			} else if (text.includes(expected)) {
				return;
			}
		}
		await sleep(150);
	}
	throw new Error(`Timed out waiting for text ${String(expected)}`);
}

async function waitForUrl(page, step, timeout) {
	const started = Date.now();
	const check = (url) =>
		step.regex ? new RegExp(step.regex).test(url) : url.includes(step.contains);
	while (Date.now() - started < timeout) {
		if (check(page.url())) return;
		await sleep(150);
	}
	throw new Error(
		`Timed out waiting for URL ${step.regex ?? step.contains}; current ${page.url()}`,
	);
}

async function captureScreenshot(page, artifactsDir, name, fullPage = false) {
	const target = path.resolve(artifactsDir, name);
	ensureDir(path.dirname(target));
	await page.screenshot({
		path: target,
		fullPage,
		animations: "disabled",
	});
	console.log(`screenshot: ${target}`);
}

async function captureAria(page, artifactsDir, name) {
	const target = path.resolve(artifactsDir, name);
	ensureDir(path.dirname(target));
	const body = page.locator("body");
	const snapshot =
		typeof body.ariaSnapshot === "function"
			? await body.ariaSnapshot()
			: await body.innerText();
	fs.writeFileSync(target, `${snapshot}\n`);
	console.log(`aria: ${target}`);
}

async function run(flags) {
	const runId = resolveRunId(flags);
	const meta = readMeta(runId);
	const paths = runPaths(runId);
	if (typeof flags.steps !== "string") {
		throw new Error("run requires --steps <steps.json>");
	}
	const steps = JSON.parse(fs.readFileSync(flags.steps, "utf8"));
	if (!Array.isArray(steps)) throw new Error("steps file must contain an array");
	ensureDir(paths.artifactsDir);
	const state = fs.existsSync(paths.browserState)
		? JSON.parse(fs.readFileSync(paths.browserState, "utf8"))
		: { cookies: [], url: null, viewport: { width: 1280, height: 900 } };

	const browser = await chromium.launch({ headless: true });
	const context = await browser.newContext({
		viewport: state.viewport ?? { width: 1280, height: 900 },
	});
	if (state.cookies?.length) await context.addCookies(state.cookies);
	const page = await context.newPage();
	let failed = false;
	try {
		if (state.url && steps[0]?.action !== "goto") {
			await page.goto(state.url, { waitUntil: "domcontentloaded", timeout: 30000 });
		}
		for (let index = 0; index < steps.length; index++) {
			const step = steps[index];
			const action = step.action;
			const timeout = step.timeout ?? DEFAULT_TIMEOUT;
			console.log(`step ${index + 1}: ${action}${step.testId ? ` [${step.testId}]` : ""}`);
			if (action === "goto") {
				const url = step.path?.startsWith("http")
					? step.path
					: `${FRONTEND_URL}${step.path ?? "/"}`;
				await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "reload") {
				await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "click") {
				await locatorFor(page, step).click({ timeout });
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "fill") {
				await locatorFor(page, step).fill(String(step.value), { timeout });
			} else if (action === "select") {
				if (step.optionLabel !== undefined) {
					await locatorFor(page, step).selectOption(
						{ label: String(step.optionLabel) },
						{ timeout },
					);
				} else {
					await locatorFor(page, step).selectOption(String(step.value), {
						timeout,
					});
				}
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "check") {
				await locatorFor(page, step).check({ timeout });
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "uncheck") {
				await locatorFor(page, step).uncheck({ timeout });
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "press") {
				if (step.testId || step.css || step.role || step.label || step.text) {
					await locatorFor(page, step).press(String(step.key), { timeout });
				} else {
					await page.keyboard.press(String(step.key));
				}
				await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
			} else if (action === "expectVisible") {
				await locatorFor(page, step).waitFor({ state: "visible", timeout });
			} else if (action === "expectHidden") {
				await locatorFor(page, step).waitFor({ state: "hidden", timeout });
			} else if (action === "expectText") {
				const locator = locatorFor(page, step);
				await locator.waitFor({ state: "visible", timeout });
				const expected = step.regex ? new RegExp(step.regex) : String(step.text);
				await waitForText(page, locator, expected, timeout);
			} else if (action === "expectUrl") {
				await waitForUrl(page, step, timeout);
			} else if (action === "expectValue") {
				const locator = locatorFor(page, step);
				const expected = String(step.value);
				const started = Date.now();
				let actual = "";
				while (Date.now() - started < timeout) {
					actual = await locator.inputValue({ timeout: 1000 }).catch(() => "");
					if (actual === expected) break;
					await sleep(150);
				}
				if (actual !== expected) {
					throw new Error(
						`Timed out waiting for value ${expected}; actual ${actual}`,
					);
				}
			} else if (action === "text") {
				console.log(await locatorFor(page, step).textContent({ timeout }));
			} else if (action === "screenshot") {
				await captureScreenshot(
					page,
					paths.artifactsDir,
					step.path,
					step.fullPage === true,
				);
			} else if (action === "aria") {
				await captureAria(page, paths.artifactsDir, step.path);
			} else if (action === "viewport") {
				await page.setViewportSize({
					width: Number(step.width),
					height: Number(step.height),
				});
			} else if (action === "waitForTimeout") {
				await sleep(Number(step.ms ?? 500));
			} else {
				throw new Error(`Unknown action: ${action}`);
			}

			if (step.waitForTestId) {
				const waitLocator = locatorFor(page, { testId: step.waitForTestId });
				await waitLocator.waitFor({ state: "visible", timeout });
				if (step.waitForText) {
					await waitForText(page, waitLocator, step.waitForText, timeout);
				}
			} else if (step.waitForText) {
				const expected = step.waitForRegex
					? new RegExp(step.waitForText)
					: String(step.waitForText);
				await waitForText(page, null, expected, timeout);
			}
			if (step.waitForUrl) {
				await waitForUrl(
					page,
					typeof step.waitForUrl === "string"
						? { contains: step.waitForUrl }
						: step.waitForUrl,
					timeout,
				);
			}
			if (typeof step.screenshot === "string") {
				await captureScreenshot(
					page,
					paths.artifactsDir,
					step.screenshot,
					step.fullPage === true,
				);
			}
			if (typeof step.aria === "string") {
				await captureAria(page, paths.artifactsDir, step.aria);
			}
		}
	} catch (error) {
		failed = true;
		await captureScreenshot(
			page,
			paths.artifactsDir,
			`failure-step-${Date.now()}.png`,
			true,
		).catch(() => {});
		console.error(`FAILED: ${error.message}`);
	} finally {
		const cookies = await context.cookies();
		const url = page.url();
		const viewport = page.viewportSize();
		fs.writeFileSync(
			paths.browserState,
			`${JSON.stringify({ cookies, url, viewport }, null, 2)}\n`,
		);
		await context.close();
		await browser.close();
	}
	if (failed) process.exit(1);
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const command = positional[0];
try {
	if (command === "seed") await seed(flags);
	else if (command === "run") await run(flags);
	else {
		console.error(
			"Usage: browser.mjs [--run-id <id>] <seed --payload <file> [--auth <alias>] [--equal-default-share] | run --steps <file>>",
		);
		process.exit(2);
	}
} catch (error) {
	console.error(`ERROR: ${error.message}`);
	process.exit(1);
}
