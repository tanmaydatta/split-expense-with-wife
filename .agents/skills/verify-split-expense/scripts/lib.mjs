import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_DIR = path.dirname(SCRIPT_DIR);
export const REPO_ROOT = path.resolve(SKILL_DIR, "../../..");
export const VERIFY_ROOT = path.join(REPO_ROOT, ".verify");
export const RUNS_ROOT = path.join(VERIFY_ROOT, "runs");
export const ARTIFACTS_ROOT = path.join(VERIFY_ROOT, "artifacts");
export const CURRENT_FILE = path.join(VERIFY_ROOT, "current");

export const BACKEND_PORT = 8787;
export const FRONTEND_PORT = 3000;
export const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;
export const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;

export function parseArgs(argv) {
	const positional = [];
	const flags = {};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg.startsWith("--")) {
			const key = arg.slice(2);
			const next = argv[i + 1];
			if (next === undefined || next.startsWith("--")) {
				flags[key] = true;
			} else {
				flags[key] = next;
				i++;
			}
		} else {
			positional.push(arg);
		}
	}
	return { positional, flags };
}

export function ensureDir(dir) {
	fs.mkdirSync(dir, { recursive: true });
}

export function readCurrentRunId() {
	if (!fs.existsSync(CURRENT_FILE)) return null;
	const value = fs.readFileSync(CURRENT_FILE, "utf8").trim();
	return value || null;
}

export function runPaths(runId) {
	const runDir = path.join(RUNS_ROOT, runId);
	return {
		runId,
		runDir,
		stateDir: path.join(runDir, "d1-state"),
		metaFile: path.join(runDir, "meta.json"),
		workerLog: path.join(runDir, "worker.log"),
		frontendLog: path.join(runDir, "frontend.log"),
		browserState: path.join(runDir, "browser-state.json"),
		seedFile: path.join(runDir, "seed.json"),
		artifactsDir: path.join(ARTIFACTS_ROOT, runId),
	};
}

export function resolveRunId(flags) {
	const runId =
		typeof flags["run-id"] === "string" ? flags["run-id"] : readCurrentRunId();
	if (!runId) {
		throw new Error("No verification run is active. Run stack.mjs up first.");
	}
	return runId;
}

export function readMeta(runId) {
	const { metaFile } = runPaths(runId);
	if (!fs.existsSync(metaFile)) {
		throw new Error(`Missing ${metaFile}. Run stack.mjs up --run-id ${runId} first.`);
	}
	return JSON.parse(fs.readFileSync(metaFile, "utf8"));
}

export function readSeedSecret() {
	const devVars = path.join(REPO_ROOT, "cf-worker", ".dev.vars");
	if (fs.existsSync(devVars)) {
		const line = fs
			.readFileSync(devVars, "utf8")
			.split(/\r?\n/)
			.find((entry) => entry.startsWith("E2E_SEED_SECRET="));
		if (line) {
			const value = line.slice("E2E_SEED_SECRET=".length).trim();
			if (value) return value;
		}
	}
	return "local-only-do-not-deploy";
}

export function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isProcessGroupAlive(pgid) {
	try {
		process.kill(-pgid, 0);
		return true;
	} catch (error) {
		return error?.code === "EPERM";
	}
}
