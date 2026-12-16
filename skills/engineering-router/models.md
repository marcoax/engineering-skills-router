# Models

Read from SKILL.md before showing the workflow (§5). It holds the primary question, which model each step runs on, and how §6 records it.

## Which model a step runs on

The user's `preferences.yaml` (where `scripts/config` says) maps two families to models: `models.claude` (default `claude-bridge/claude-opus-5-5`) and `models.openai` (default `openai-codex/gpt-6-sol`). The provider prefix must match the harness's provider IDs: when the harness names them differently, tell the user to adjust it.

**The run's primary family** is `primary` in `.router/state.json`, the source for every model the run uses once the state exists. The first write takes it from `primary` in the user's `preferences.yaml` (default `claude`); the primary question, or the reply `primary <family>` before `go`, may change it; a recomposition (`scripts/state … compose` without `--new`) keeps it. The run keeps it to the end, resume included. The user's choice lives in the state alone: `preferences.yaml` stays as the user wrote it.

## The primary question

On a new run, once the state is written with status `selecting` and before the workflow is shown, settle which family is primary, where step subagents can run both families: a subagent tool that takes an explicit model, and a provider for each family. Claude Code's subagents run only Claude, so there the run goes straight to the workflow. Settle it once per run, on its first write: a recomposed or resumed run keeps its family.

A fixed `primary: claude` or `primary: openai` is the user's answer already. Both routes below ask nothing and print a `primary:` line: show under `Models:` that the family comes from `preferences.yaml` and that `primary <other family>` changes it before `go`.

With `primary: session` on Pi, call `router_primary` as usual. It stores the family matching the current Pi model instead of asking. Show that the primary follows the session. If the model does not match either configured family model ID, ask the user to select one in Pi and retry before showing the workflow. The tool does not switch models. Outside Pi, use the numbered question when there is no fixed primary and the harness can reach both families.

- **Pi**: call the `router_primary` tool with the repo root and the target repo; it shows a select menu and stores the answer. When it returns a numbered question instead (no selector in this session), ask it as below.
- **Without a selector**: run `scripts/state <target repo> primary`; ask the question it prints, then set the answer with `scripts/state <target repo> primary <n|family>`; an empty answer is `1`, the current family.

The answer, or the preset family, becomes the run's `primary`; the workflow shown next, step models and the reviews' family included, follows it. A `primary <family>` reply before `go` goes through `scripts/state <target repo> reply primary <family>`.

A step subagent uses its first phase's `model` preference: a family (`claude` or `openai`), `opposite` (the family opposite the run's primary), or an exact `provider/model-id`. With no preference it uses the primary. A review always uses the family opposite the actual writer; an exact model preference applies only if it belongs to that reviewer family. `scripts/state <target repo> start <n|id>` resolves, records and prints the dispatch model. Pass the model explicitly every time, since subagent defaults may point elsewhere: as `provider/model-id` where the subagent tool takes one, else as the tool's name for that model (Claude Code's Agent tool takes only an alias, such as `opus` for a `claude-opus-*` ID). `effort` (`low` | `medium` | `high`, unset = the harness default) is the thinking level of every step subagent, passed the way the subagent tool takes it (Pi: `provider/model-id:<effort>`). Main-session steps keep the session's model.

**A step's family is the one it actually runs on.** A harness whose subagents run only its own vendor's models (Claude Code: only Claude) runs every step on that family, whatever `primary` or a phase's `model` says: say so once in the workflow (`primary openai, not reachable here: steps run on claude`), and record the model those steps actually run on. The review steps' family: [cross-family-review.md](cross-family-review.md).

Show each step's step model (and effort when set) on its line in §5, as `scripts/state … show` does, and the `Models:` line with the run's `primary`, as `show` prints it last.

## Step model

Every step that ran records the model it actually ran on in its `model` field, and its effort in `effort`; a step that never ran (pending, or skipped without running) keeps `model` `null`. For delegated work, `start` records the actual dispatch choice before execution. For other main-session work and historical records, sources are:

1. the step's **agent record**;
2. the model you passed to the step's subagent (as the user's `preferences.yaml` names it, also where the tool took only an alias), or the backend `review_other_family` reported;
3. for a main-session step, the session's model as the harness names it (the same ID `scripts/record --session-model` gets).

Effort takes 1, then 2; with neither it stays `null` (the harness default), never the session's. Record each ID verbatim, as its source names it, with no provider prefix added.

A delegated step starts with `start <n>`: the resolved model and preferences' effort are recorded and printed. Dispatch exactly those settings. For an approved same-family fallback or an executor whose preflight names different settings, pass the actual choice with `start <n> --model <id> [--effort <level>]`. A restart keeps the recorded settings unless explicitly overridden; a model/family change still needs the approval in [resume.md](resume.md). If the executor cannot honor the choice, resolve that before dispatch or restart, never change attribution on delivery. Main-session steps use `step <n> running --main-session --model <session model> [--effort <level>]` (router and conversational steps need no `--main-session`).

A covered step takes its covering step's model and effort: the script copies them when the covering step starts (if the covered step has no model yet) and when it closes. A covered step with its own agent record is closed separately, after its covering step: `step <id> done --outcome "..." --model <id>`.

## Agent record

A step's own, optional statement of which agent ran it. Any skill may print one; skills without it (every vendor skill today) fall back to sources 2 and 3. Two forms, same fields:

- a line `Agent: <agent name> | <harness> | <model ID> | effort <level>` in the step's output: it belongs to the step that printed it;
- an `agent` field under a step id in the step's YAML handoff (`<step-id>.agent`, e.g. `implementation.agent`): it belongs to the named step, which may be a step it covers.

When a step prints several agent records for itself, the last one wins.
