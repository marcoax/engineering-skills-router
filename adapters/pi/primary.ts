// The primary question as Pi's select menu: a tool the router calls on a new run before it shows
// the workflow (SKILL.md §5). Options and answer go through `scripts/state <target> primary`,
// the same command as the numbered text question, so the state has one writer. When the user's
// preferences name `primary`, it asks nothing and says so, as `scripts/state … primary` does.
import { execFile } from "node:child_process";
import * as path from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import type { Type as TypeBuilder } from "typebox";

const TOOL = "router_primary";

// `scripts/state <target> primary --json`: the family the preferences set (or null) and the options.
type Option = { family: string; label: string; current: boolean };
type Primary = { preferences: string | null; options: Option[]; sessionPrimary?: string | null };

// Runs as `session`, the Pi session the tool was called in: only the workflow's owner may answer (ADR 0002).
async function runState(root: string, target: string, session: string | undefined, ...args: string[]): Promise<string> {
	try {
		const as = session ? ["--session", session] : [];
		const { stdout } = await promisify(execFile)("node", [path.join(root, "scripts/state"), target, "primary", ...args, ...as], { timeout: 15000 });
		return stdout.trim();
	} catch (e: any) {
		throw new Error((e.stderr || e.message).trim());
	}
}

// `Type` is Pi's TypeBox builder, passed in by index.ts so this module loads without Pi installed.
export default function registerPrimaryQuestion(pi: ExtensionAPI, Type: typeof TypeBuilder) {
	pi.registerTool({
		name: TOOL,
		label: "Router primary family",
		description:
			"Engineering router: settle the primary family for a new run and store it in .router/state.json. With primary: session it uses Pi's active configured model without asking. A fixed primary also skips the question; otherwise it shows a menu or returns a numbered question without a selector.",
		promptGuidelines: [`Use ${TOOL} only when the engineering-router skill says to ask the primary question.`],
		parameters: Type.Object({
			root: Type.String({ description: "The router checkout (repo root) the run works from" }),
			target: Type.String({ description: "The target repo holding .router/state.json" }),
		}),
		async execute(_id, { root, target }, _signal, _update, ctx: Pick<ExtensionToolContext, "hasUI" | "ui" | "sessionManager" | "model">) {
			const reply = (text: string) => ({ content: [{ type: "text" as const, text }], details: {} });
			const session = ctx.sessionManager?.getSessionId();
			const state = (r: string, t: string, ...args: string[]) => runState(r, t, session, ...args);
			const active = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "";
			const { preferences, options, sessionPrimary }: Primary = JSON.parse(await state(root, target, "--json", "--model", active));
			if (sessionPrimary !== undefined) {
				if (!sessionPrimary) throw new Error(`primary: session cannot match ${active || "the current Pi model"}. Select one of ${options.map((o) => o.label).join(" or ")} in Pi, then retry before showing the workflow.`);
				return reply(`${await state(root, target, sessionPrimary)}\nPrimary follows the Pi session model: ${active}.`);
			}
			// A family set in preferences.yaml is the user's answer already: no question.
			if (preferences) return reply(await state(root, target));
			if (!ctx.hasUI) {
				const question = await state(root, target);
				return reply(`${question}\nNo selector in this session: ask this numbered question, then run scripts/state ${target} primary <n>.`);
			}
			const labels = options.map((o) => o.label);
			const picked = await ctx.ui.select("Primary model family for this run", labels);
			// Dismissing the menu keeps the preselected, current family (listed first).
			const choice = options.find((o) => o.label === picked) ?? options[0];
			return reply(await state(root, target, choice.family));
		},
	});
}
