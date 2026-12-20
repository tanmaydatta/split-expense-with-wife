#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import {
	ARTIFACTS_ROOT,
	BACKEND_PORT,
	BACKEND_URL,
	CURRENT_FILE,
	FRONTEND_PORT,
	FRONTEND_URL,
	REPO_ROOT,
	RUNS_ROOT,
	VERIFY_ROOT,
	ensureDir,
	isProcessGroupAlive,
	parseArgs,
	readCurrentRunId,
	readMeta,
	readSeedSecret,
	resolveRunId,
	runPaths,
	sleep,
} from "./lib.mjs";

const WRANGLER_BIN = path.join(REPO_ROOT, "node_modules", ".bin", "wrangler");
const CRACO_BIN = path.join(REPO_ROOT, "node_modules", ".bin", "craco");
const CF_WORKER_DIR = path.join(REPO_ROOT, "cf-worker");

function portOpen(port) {
	return new Promise((resolve) => {
		const socket = net.createConnection({ host: "127.0.0.1", port });
		const done = (open) => {
			socket.destroy();
			resolve(open);
		};
		socket.setTimeout(500);
		socket.once("connect", () => done(true));
		socket.once("timeout", () => done(false));
		socket.once("error", () => done(false));
	});
}

async function waitFor(check, timeoutMs, label) {
	const started = Date.now();
	let lastError = null;
	while (Date.now() - started < timeoutMs) {
		try {
			const value = await check();
			if (value) return value;
		} catch (error) {
			lastError = error;
		}
		await sleep(500);
	}
	const detail = lastError ? ` Last error: ${lastError.message}` : "";
	throw new Error(`Timed out waiting for ${label}.${detail}`);
}

function logTail(file, lines = 30) {
	if (!fs.existsSync(file)) return "(no log)";
	return fs
		.readFileSync(file, "utf8")
		.trimEnd()
		.split(/\r?\n/)
		.slice(-lines)
		.join("\n");
}

function stopGroup(pgid) {
	if (!pgid || !isProcessGroupAlive(pgid)) return;
	try {
		process.kill(-pgid, "SIGTERM");
	} catch {}
}

async function stopGroups(pgids) {
	for (const pgid of pgids) stopGroup(pgid);
	const started = Date.now();
	while (Date.now() - started < 5000) {
		if (pgids.every((pgid) => !isProcessGroupAlive(pgid))) return;
		await sleep(200);
	}
	for (const pgid of pgids) {
		if (pgid && isProcessGroupAlive(pgid)) {
			try {
				process.kill(-pgid, "SIGKILL");
			} catch {}
		}
	}
	await sleep(200);
}

function makeRunId() {
	const now = new Date();
	const pad = (n) => String(n).padStart(2, "0");
	return `run-${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
}

async function up(flags) {
	const runId = typeof flags["run-id"] === "string" ? flags["run-id"] : makeRunId();
	const paths = runPaths(runId);
	if (fs.existsSync(paths.metaFile)) {
		throw new Error(
			`Run ${runId} already exists at ${paths.runDir}. Run stack.mjs down --run-id ${runId} first or choose another --run-id.`,
		);
	}
	const busy = [];
	if (await portOpen(BACKEND_PORT)) busy.push(BACKEND_PORT);
	if (await portOpen(FRONTEND_PORT)) busy.push(FRONTEND_PORT);
	if (busy.length > 0) {
		throw new Error(
			`Port(s) ${busy.join(", ")} are already in use. Stop the process that owns them before starting a verification run.`,
		);
	}
	const existingRun = readCurrentRunId();
	if (existingRun) {
		const existingMeta = runPaths(existingRun).metaFile;
		if (fs.existsSync(existingMeta)) {
			const meta = JSON.parse(fs.readFileSync(existingMeta, "utf8"));
			if (
				isProcessGroupAlive(meta.workerPgid) ||
				isProcessGroupAlive(meta.frontendPgid)
			) {
				throw new Error(
					`Run ${existingRun} still has processes alive. Run stack.mjs down --run-id ${existingRun} first.`,
				);
			}
		}
	}

	ensureDir(VERIFY_ROOT);
	ensureDir(RUNS_ROOT);
	ensureDir(paths.runDir);
	ensureDir(paths.artifactsDir);
	const secret = readSeedSecret();

	const migrate = spawnSync(
		WRANGLER_BIN,
		[
			"d1",
			"migrations",
			"apply",
			"splitexpense-dev",
			"--local",
			"--persist-to",
			paths.stateDir,
		],
		{
			cwd: CF_WORKER_DIR,
			encoding: "utf8",
			maxBuffer: 20 * 1024 * 1024,
			env: { ...process.env, E2E_SEED_SECRET: secret },
		},
	);
	if (migrate.status !== 0) {
		throw new Error(
			`Local D1 migration failed (exit ${migrate.status}${migrate.error ? `, ${migrate.error.message}` : ""}).\n${migrate.stdout ?? ""}\n${migrate.stderr ?? ""}`,
		);
	}

	const workerOut = fs.openSync(paths.workerLog, "w");
	const worker = spawn(
		WRANGLER_BIN,
		["dev", "--port", String(BACKEND_PORT), "--persist-to", paths.stateDir],
		{
			cwd: CF_WORKER_DIR,
			env: { ...process.env, E2E_SEED_SECRET: secret },
			detached: true,
			stdio: ["ignore", workerOut, workerOut],
		},
	);
	worker.unref();

	const frontendOut = fs.openSync(paths.frontendLog, "w");
	const frontend = spawn(CRACO_BIN, ["start"], {
		cwd: REPO_ROOT,
		env: {
			...process.env,
			PORT: String(FRONTEND_PORT),
			BROWSER: "none",
			REACT_APP_API_BASE_URL: `${BACKEND_URL}/.netlify/functions`,
			REACT_APP_AUTH_BASE_URL: BACKEND_URL,
		},
		detached: true,
		stdio: ["ignore", frontendOut, frontendOut],
	});
	frontend.unref();

	const meta = {
		runId,
		repoRoot: REPO_ROOT,
		stateDir: paths.stateDir,
		runDir: paths.runDir,
		artifactsDir: paths.artifactsDir,
		backendUrl: BACKEND_URL,
		frontendUrl: FRONTEND_URL,
		workerPgid: worker.pid,
		frontendPgid: frontend.pid,
		startedAt: new Date().toISOString(),
	};
	fs.writeFileSync(paths.metaFile, `${JSON.stringify(meta, null, 2)}\n`);
	fs.writeFileSync(CURRENT_FILE, `${runId}\n`);

	try {
		await waitFor(
			async () => {
				if (!isProcessGroupAlive(worker.pid)) {
					throw new Error(`Worker exited early:\n${logTail(paths.workerLog)}`);
				}
				const response = await fetch(`${BACKEND_URL}/health`);
				if (!response.ok) return false;
				const body = await response.json();
				return body?.status === "ok";
			},
			60000,
			"worker /health",
		);
		await waitFor(
			async () => {
				if (!isProcessGroupAlive(frontend.pid)) {
					throw new Error(
						`Frontend exited early:\n${logTail(paths.frontendLog)}`,
					);
				}
				const response = await fetch(`${FRONTEND_URL}/`);
				if (!response.ok) return false;
				const html = await response.text();
				return html.includes("Split Expense");
			},
			180000,
			"frontend dev server",
		);
	} catch (error) {
		await stopGroups([worker.pid, frontend.pid]);
		try {
			fs.rmSync(paths.runDir, { recursive: true, force: true });
		} catch {}
		if (readCurrentRunId() === runId) {
			fs.rmSync(CURRENT_FILE, { force: true });
		}
		throw error;
	}

	console.log(`run-id: ${runId}`);
	console.log(`run-dir: ${paths.runDir}`);
	console.log(`artifacts-dir: ${paths.artifactsDir}`);
	console.log(`backend: ${BACKEND_URL}`);
	console.log(`frontend: ${FRONTEND_URL}`);
	console.log(`worker-pgid: ${worker.pid}`);
	console.log(`frontend-pgid: ${frontend.pid}`);
}

function listeningPgids(port) {
	const result = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], {
		encoding: "utf8",
	});
	if (result.status !== 0) return [];
	const pids = result.stdout
		.split(/\s+/)
		.map((value) => Number(value))
		.filter((value) => Number.isFinite(value) && value > 0);
	const pgids = new Set();
	for (const pid of pids) {
		const ps = spawnSync("ps", ["-o", "pgid=", "-p", String(pid)], {
			encoding: "utf8",
		});
		const pgid = Number(ps.stdout.trim());
		if (Number.isFinite(pgid) && pgid > 0) pgids.add(pgid);
	}
	return [...pgids];
}

async function doctor(flags) {
	const runId = resolveRunId(flags);
	const meta = readMeta(runId);
	const failures = [];
	const checks = [];
	const ok = (label) => checks.push(`OK   ${label}`);
	const fail = (label, detail) => {
		checks.push(`FAIL ${label}${detail ? `: ${detail}` : ""}`);
		failures.push(label);
	};

	if (isProcessGroupAlive(meta.workerPgid)) ok("worker process group alive");
	else fail("worker process group alive", `pgid ${meta.workerPgid} is gone`);
	if (isProcessGroupAlive(meta.frontendPgid)) ok("frontend process group alive");
	else fail("frontend process group alive", `pgid ${meta.frontendPgid} is gone`);

	const backendPgids = listeningPgids(BACKEND_PORT);
	if (backendPgids.includes(meta.workerPgid)) ok("port 8787 owned by this run");
	else
		fail(
			"port 8787 owned by this run",
			`listening pgids [${backendPgids.join(", ")}], expected ${meta.workerPgid}`,
		);
	const frontendPgids = listeningPgids(FRONTEND_PORT);
	if (frontendPgids.includes(meta.frontendPgid)) ok("port 3000 owned by this run");
	else
		fail(
			"port 3000 owned by this run",
			`listening pgids [${frontendPgids.join(", ")}], expected ${meta.frontendPgid}`,
		);

	try {
		const response = await fetch(`${BACKEND_URL}/health`);
		const body = await response.json();
		if (response.ok && body?.status === "ok") ok("backend /health");
		else fail("backend /health", `status ${response.status}`);
	} catch (error) {
		fail("backend /health", error.message);
	}

	try {
		const response = await fetch(`${FRONTEND_URL}/`);
		const html = await response.text();
		if (response.ok && html.includes("Split Expense")) ok("frontend serves Split Expense");
		else fail("frontend serves Split Expense", `status ${response.status}`);
	} catch (error) {
		fail("frontend serves Split Expense", error.message);
	}

	if (fs.existsSync(meta.stateDir)) ok("disposable D1 state directory exists");
	else fail("disposable D1 state directory exists", meta.stateDir);

	try {
		const response = await fetch(`${BACKEND_URL}/test/seed`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		});
		if (response.status === 404 || response.status === 401 || response.status === 403) {
			ok("seed endpoint is gated without the secret");
		} else {
			fail(
				"seed endpoint is gated without the secret",
				`expected 404/401/403 without secret, got ${response.status}`,
			);
		}
		const authed = await fetch(`${BACKEND_URL}/test/seed`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-E2E-Seed-Secret": readSeedSecret(),
			},
			body: "{}",
		});
		if (authed.ok) ok("seed endpoint accepts this run's secret");
		else fail("seed endpoint accepts this run's secret", `status ${authed.status}`);
	} catch (error) {
		fail("seed endpoint secret checks", error.message);
	}

	console.log(`run-id: ${runId}`);
	for (const line of checks) console.log(line);
	if (failures.length > 0) process.exit(1);
}

async function down(flags) {
	const runId = resolveRunId(flags);
	const meta = readMeta(runId);
	await stopGroups([meta.workerPgid, meta.frontendPgid]);
	const paths = runPaths(runId);
	fs.rmSync(paths.runDir, { recursive: true, force: true });
	if (readCurrentRunId() === runId) {
		fs.rmSync(CURRENT_FILE, { force: true });
	}
	console.log(`stopped: ${runId}`);
	console.log(`removed scratch: ${paths.runDir}`);
	if (fs.existsSync(paths.artifactsDir)) {
		console.log(`kept artifacts: ${paths.artifactsDir}`);
	} else {
		console.log(`no artifacts captured at: ${paths.artifactsDir}`);
	}
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const command = positional[0];
try {
	if (command === "up") await up(flags);
	else if (command === "doctor") await doctor(flags);
	else if (command === "down") await down(flags);
	else {
		console.error(
			"Usage: stack.mjs <up|doctor|down> [--run-id <id>]",
		);
		process.exit(2);
	}
} catch (error) {
	console.error(`ERROR: ${error.message}`);
	process.exit(1);
}
