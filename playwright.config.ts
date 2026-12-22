import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";

// Load environment variables from .env file
dotenv.config({ path: ".env" });

// Load test-specific .env file if it exists
dotenv.config({ path: ".env.test", override: false });

const backendUrl = process.env.E2E_BACKEND_URL || "http://localhost:8787";
const useLocalBackend = backendUrl.startsWith("http://localhost");

// Local commands should work without exporting E2E_SEED_SECRET by hand.
// The worker reads the same value from cf-worker/.dev.vars, so reuse it here
// for the seed fixtures and for the spawned wrangler dev process.
function resolveSeedSecret(): string {
	if (process.env.E2E_SEED_SECRET) return process.env.E2E_SEED_SECRET;
	try {
		const devVars = fs.readFileSync(
			path.resolve("cf-worker/.dev.vars"),
			"utf8",
		);
		const line = devVars
			.split(/\r?\n/)
			.find((entry) => entry.startsWith("E2E_SEED_SECRET="));
		const value = line?.slice("E2E_SEED_SECRET=".length).trim();
		if (value) return value;
	} catch {
		// Fall through to the same default the local worker uses.
	}
	return "local-only-do-not-deploy";
}

const seedSecret = resolveSeedSecret();
if (useLocalBackend) process.env.E2E_SEED_SECRET = seedSecret;

const slowMoRaw = Number(process.env.PLAYWRIGHT_SLOWMO ?? 0);
const slowMo = Number.isFinite(slowMoRaw) && slowMoRaw > 0 ? slowMoRaw : 0;
const workersRaw = Number(process.env.E2E_WORKERS ?? 4);
const workers = Number.isFinite(workersRaw) && workersRaw > 0 ? workersRaw : 4;

// These specs use the static synthetic preview server and their own config
// (playwright.bulk-categories.config.ts). Running them under the app config
// makes them intercept and abort every localhost request.
const PREVIEW_SPECS = [
	"**/budget-category-badges.spec.ts",
	"**/budget-rename.spec.ts",
	"**/budget-transfers.spec.ts",
	"**/bulk-categories.spec.ts",
	"**/category-insights.spec.ts",
];

/**
 * @see https://playwright.dev/docs/test-configuration
 *
 * To enable slow motion for debugging, use:
 * PLAYWRIGHT_SLOWMO=1000 yarn playwright test --headed
 *
 * Or use debug mode (enables slow motion automatically):
 * yarn playwright test --debug
 *
 * For specific tests:
 * PLAYWRIGHT_SLOWMO=500 yarn playwright test --grep "test name" --headed
 *
 * Backend selection:
 *   - default: local cf-worker via wrangler dev (http://localhost:8787)
 *   - override: E2E_BACKEND_URL=https://budget-dev.wastd.dev
 *     (skips fixture-based tests automatically)
 */
export default defineConfig({
	testDir: "./src/e2e",
	testIgnore: PREVIEW_SPECS,
	/* Run tests in parallel; each seeded test owns its own household */
	fullyParallel: true,
	/* Fail the build on CI if you accidentally left test.only in the source code. */
	forbidOnly: !!process.env.CI,
	/* More retries on CI for flaky tests */
	retries: process.env.CI ? 3 : 0,
	/* Parallel files against the local worker */
	workers,
	/* Reporter to use. See https://playwright.dev/docs/test-reporters */
	reporter: [["list"], ["html", { open: "never" }]],
	/* Longer timeout for CI */
	timeout: 100 * 1000,

	/* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
	use: {
		/* Base URL to use in actions like `await page.goto('/')`. */
		baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000",
		serviceWorkers: "block",
		// Our app uses data-test-id for selectors; align Playwright's getByTestId
		testIdAttribute: "data-test-id",
		/* Longer action timeout for CI */
		actionTimeout: 30 * 1000,

		/* Collect trace only when debugging or retrying a failure. */
		trace: process.env.PW_TRACE === "on" ? "on" : "on-first-retry",

		/* Screenshot on failure */
		screenshot: "only-on-failure",

		/* Video recording is opt-in because it slows every test. */
		video: process.env.PW_VIDEO === "1" ? "retain-on-failure" : "off",

		/* Slow motion only when explicitly requested for debugging. */
		launchOptions: {
			slowMo,
		},
	},

	/* Configure projects for major browsers */
	projects: [
		{
			name: "chromium",
			use: { ...devices["Desktop Chrome"] },
		},
		{
			name: "firefox",
			use: { ...devices["Desktop Firefox"] },
		},
		{
			name: "webkit",
			use: { ...devices["Desktop Safari"] },
		},
		/* Test against mobile viewports. */
		{
			name: "Mobile Chrome",
			use: { ...devices["Pixel 5"] },
		},
		{
			name: "Mobile Safari",
			use: { ...devices["iPhone 12"] },
		},
	],

	/* Run frontend (and local cf-worker if applicable) before starting the tests */
	webServer: [
		...(useLocalBackend
			? [
					{
						command: "cd cf-worker && yarn dev --port=8787",
						url: "http://localhost:8787/health",
						reuseExistingServer: !process.env.CI,
						timeout: process.env.CI ? 180 * 1000 : 120 * 1000,
						env: {
							E2E_SEED_SECRET: seedSecret,
						},
					},
				]
			: []),
		{
			command: "yarn start",
			url: "http://localhost:3000",
			reuseExistingServer: !process.env.CI,
			timeout: process.env.CI ? 180 * 1000 : 120 * 1000,
			env: {
				REACT_APP_API_BASE_URL: `${backendUrl}/.netlify/functions`,
				REACT_APP_AUTH_BASE_URL: backendUrl,
				BROWSER: "none",
			},
		},
	],
});
