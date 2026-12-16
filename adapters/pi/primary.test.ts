// Run: node --test adapters/pi/primary.test.ts (also run by the pre-commit hook).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import registerPrimaryQuestion from "./primary.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
// Never the maintainer's configuration: no explicit location, an empty XDG config root.
delete process.env.ENGINEERING_ROUTER_CONFIG;
process.env.XDG_CONFIG_HOME = path.join(os.tmpdir(), `router-no-user-config-${process.pid}`);
const CLAUDE = "claude (claude-bridge/claude-opus-5-5)";
const OPENAI = "openai (openai-codex/gpt-6-sol)";

// A router checkout with its own preferences (no `primary` unless given), and a target repo with
// a new run's state on claude.
const fixture = (status = "selecting", preset?: string) => {
	const router = fs.mkdtempSync(path.join(os.tmpdir(), "router checkout-"));
	fs.cpSync(path.join(ROOT, "scripts"), path.join(router, "scripts"), { recursive: true });
	for (const dir of ["skills", "catalog", "node_modules"]) fs.symlinkSync(path.join(ROOT, dir), path.join(router, dir));
	fs.mkdirSync(path.join(router, "config"));
	fs.writeFileSync(path.join(router, "config/preferences.yaml"), `preferences:\n  update_check_days: 0\n${preset ? `  primary: ${preset}\n` : ""}`);
	const target = fs.mkdtempSync(path.join(os.tmpdir(), "router-primary-"));
	fs.mkdirSync(path.join(target, ".router"));
	const doc = fs.readFileSync(path.join(ROOT, "skills/engineering-router/state.md"), "utf8");
	const state = JSON.parse(doc.match(/```json\n([\s\S]*?)```/)![1]);
	state.status = status;
	state.primary = "claude";
	if (status === "selecting") for (const s of state.steps) Object.assign(s, { status: "pending", outcome: null, model: null, effort: null });
	fs.writeFileSync(path.join(target, ".router/state.json"), JSON.stringify(state));
	const primary = () => JSON.parse(fs.readFileSync(path.join(target, ".router/state.json"), "utf8")).primary;
	const cleanup = () => [router, target].forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
	return { router, target, primary, cleanup };
};

// Pi lends the extension its TypeBox builder; this stand-in records the schema it is given.
const Type = {
	Object: (properties: object) => ({ type: "object", properties }),
	String: (options: object) => ({ type: "string", ...options }),
};

const tool = () => {
	const tools: any[] = [];
	registerPrimaryQuestion({ registerTool: (t: any) => tools.push(t) } as any, Type as any);
	assert.equal(tools.length, 1);
	return tools[0];
};

test("the tool takes the router checkout and the target repo, both strings", () => {
	const { parameters } = tool();
	assert.equal(parameters.type, "object");
	assert.deepEqual(Object.keys(parameters.properties), ["root", "target"]);
	for (const p of Object.values(parameters.properties) as any[]) assert.equal(p.type, "string");
});

// The tool runs scripts/state as the Pi session; the state.md example is owned by session-example.
const asSession = (session: string) => ({ getSessionId: () => session });
const run = async (f: ReturnType<typeof fixture>, ctx: object) => {
	const result = await tool().execute("call-1", { root: f.router, target: f.target }, undefined, undefined, { sessionManager: asSession("session-example"), ...ctx });
	return result.content.map((c: any) => c.text).join("\n");
};

test("Pi asks the primary question with a select menu, the current family preselected", async () => {
	const f = fixture();
	try {
		const asked: string[][] = [];
		const text = await run(f, { hasUI: true, ui: { select: async (_title: string, options: string[]) => (asked.push(options), OPENAI) } });
		assert.deepEqual(asked, [[CLAUDE, OPENAI]]);
		assert.equal(f.primary(), "openai");
		assert.match(text, /state: primary openai/);
	} finally {
		f.cleanup();
	}
});

test("Pi keeps the current family when the menu is dismissed", async () => {
	const f = fixture();
	try {
		await run(f, { hasUI: true, ui: { select: async () => undefined } });
		assert.equal(f.primary(), "claude");
	} finally {
		f.cleanup();
	}
});

test("without a selector Pi hands the numbered question back to the router", async () => {
	const f = fixture();
	try {
		const text = await run(f, { hasUI: false, ui: { select: async () => assert.fail("no selector without UI") } });
		assert.match(text, new RegExp(`1\\. ${CLAUDE.replace(/[()]/g, "\\$&")}  current\\n2\\. ${OPENAI.replace(/[()]/g, "\\$&")}`));
		assert.match(text, /primary <n>/);
		assert.equal(f.primary(), "claude");
	} finally {
		f.cleanup();
	}
});

test("Pi does not ask once the workflow has started", async () => {
	const f = fixture("running");
	try {
		await assert.rejects(run(f, { hasUI: true, ui: { select: async () => assert.fail("asked on a started run") } }), /before the workflow starts/);
		assert.equal(f.primary(), "claude");
	} finally {
		f.cleanup();
	}
});

test("Pi asks nothing when preferences.yaml sets primary, and names the family and the reply that changes it", async () => {
	for (const hasUI of [true, false]) {
		const f = fixture("selecting", "claude");
		try {
			const text = await run(f, { hasUI, ui: { select: async () => assert.fail("asked although preferences.yaml sets primary") } });
			assert.match(text, /^primary: claude \(preferences\.yaml sets primary: claude\): no question\./);
			assert.match(text, /"primary openai" changes it/);
			assert.equal(f.primary(), "claude");
		} finally {
			f.cleanup();
		}
	}
});

test("session routing uses the active configured model without a second choice", async () => {
	const f = fixture("selecting", "session");
	try {
		const ctx = { hasUI: true, ui: { select: async () => assert.fail("asked despite session routing") } };
		await assert.rejects(run(f, { ...ctx, model: { provider: "openai-codex", id: "gpt-6.2-sol" } }), /Select one of/);
		assert.equal(f.primary(), "claude");
		assert.match(await run(f, { ...ctx, model: { provider: "openai-codex", id: "gpt-6-sol" } }), /Primary follows the Pi session model/);
		assert.equal(f.primary(), "openai");
		await run(f, { ...ctx, model: { provider: "anthropic", id: "claude-opus-5-5" } });
		assert.equal(f.primary(), "claude");
	} finally {
		f.cleanup();
	}
});

test("the answer is stored as the Pi session, which another session's workflow refuses", async () => {
	const f = fixture();
	const saved = { ...process.env };
	// Not the session this test runs in: only the Pi session the tool is given.
	for (const k of ["ROUTER_SESSION", "CLAUDE_CODE_SESSION_ID", "PI_SESSION_ID"]) delete process.env[k];
	try {
		await assert.rejects(
			run(f, { sessionManager: asSession("pi-other"), hasUI: true, ui: { select: async () => OPENAI } }),
			/owned by session session-example/,
		);
		assert.equal(f.primary(), "claude");
		await run(f, { hasUI: true, ui: { select: async () => OPENAI } });
		assert.equal(f.primary(), "openai");
	} finally {
		Object.assign(process.env, saved);
		f.cleanup();
	}
});
