# Engineering Skills Router

The router composes a workflow of skills for an engineering task, runs it step by step, and records what ran on which models.

## Language

**Classification fact**:
A property of the change itself, recorded with evidence from the task or an inspected file, that sets a minimum risk under the classification policy (an authorization, payment or destructive change, sensitive data, a public contract). A word in the task is not a fact.
_Avoid_: keyword, trigger, risk signal

**Classification policy**:
The versioned criteria for type, risk and complexity and the minimum risk each fact sets ([classification.md](skills/engineering-router/classification.md)). A run keeps the revision it was classified under.
_Avoid_: rules, risk score

**Standalone skill execution**:
The execution of one chosen primary skill for a task without composing a router workflow, including any calls to other skills required by its instructions. The primary skill can be named explicitly or chosen through a recommendation.
_Avoid_: direct work (which already means work without a vendor skill)

**Standalone skill recommendation**:
Advice on which skill best fits a task, with a reason and any useful alternatives. A recommendation leaves execution to the user's subsequent choice.
_Avoid_: workflow proposal (for a recommendation of one skill)

**Session model**:
The model running the main conversation that coordinates the workflow, as distinct from the **step model** a delegated step uses.
_Avoid_: primary family, step model

**Step model**:
The model a step actually ran on. Every step that ran has one; only a step that did not run has none.
_Avoid_: session model (for a step), default model

**Step result**:
What a delegated step delivers: a JSON object naming the step and its attempt, a verdict (`done`, `fixes` or `blocked`) and the artifacts the step declared. An accepted `done` step result closes the step, with its summary as the outcome and any produced handoff values recorded; a review step can also close on its accepted `fixes` verdict, once every finding it reported is decided. A skill step that ran in the main session says so with `--main-session`.
_Avoid_: ready marker, completion phrase

**Attempt**:
One execution of a delegated step: a review pass for a declared purpose, or a fixes run, which has none. A restart opens a new attempt, making an earlier attempt's result stale.
_Avoid_: pass (a review purpose can survive a retry)

**Coordinating step**:
The review step that holds its findings and their decisions, and on which the fixes run and its re-check are attempts ([ADR 0007](docs/adr/0007-decisions-without-a-review-pass.md)).
_Avoid_: fixes step

**Actionable finding**:
A finding a review step reported that has no decision yet (`fixed`, `declined` or `deferred`). While one is actionable the review step stays running.
_Avoid_: open finding, pending finding

**Fixes run**:
The attempt on a review step that fixes its actionable findings, on the model that wrote the code, and records `fixed` on each one it fixed. It is not a review pass.
_Avoid_: fixes pass, fix step

**Re-check**:
The one review pass a behavior-changing fix declares in its fixes run's `recheck`, for that change only; the review step waits for it before closing.
_Avoid_: second review, decisions pass

**Step boundary**:
The moment after one step has closed and before the next one starts. The step's note and the workflow state are written, so it is the only point where the workflow can pause on purpose and resume in a new session. An interrupted step resumes from its progress record instead.
_Avoid_: checkpoint, mid-step pause

**Run**:
One execution of a workflow, from `compose --new` to its end, identified by `run` in `.router/state.json`. Its step notes start with `run: <run>`; a note of another run is never this run's evidence. A finished or discarded run is archived with its notes in `.router/runs/<run>/`.
_Avoid_: session (a run can outlive one)

**Owner**:
The one session that may change a run's state (`owner.session`), enforced by `scripts/state`. It changes only through `claim` (no owner yet) or an explicit `takeover --previous-closed` ([ADR 0002](docs/adr/0002-workflow-ownership.md)).
_Avoid_: lock holder (the lock lasts one command)

**Progress record**:
What a running step has saved so far: work done, next work, limits, the checkout it saw and the checks it ran, each tied to the content of its scope ([ADR 0003](docs/adr/0003-progress-records.md)). `recover --env` reads it back after an interruption. A step interrupted and not yet resumed is a **recoverable error**: neither active work, nor waiting for a decision, nor done.
_Avoid_: checkpoint (an explicit user checkpoint is a pause), snapshot

**Interrupted step**:
A step whose agent stopped before handing back (timeout, quota, unavailable model). It stays `running`: neither done nor waiting for a decision.
_Avoid_: failed step, crashed step

**Primary family**:
The family (`claude` or `openai`) used as the basis for a run's model routing. It can follow the **session model**, but does not change it.
_Avoid_: default model, main model

**Primary question**:
The single-select question a new run asks before the workflow is shown, where subagents can run both families: keep the primary family or switch it for this run.
_Avoid_: model picker

**Agent record**:
A step's own statement of which agent ran it, on which harness, model and effort. It is evidence of the step model; delegated dispatch settings are recorded before execution and checked against it.
_Avoid_: agent line, attribution

**Cross-family review**:
A code review run by a model of the family opposite to the one that wrote the code under review (the implementation or its fixes). A review on the same family, where the other is unreachable, is a **same-family review** and is never called cross-family.
_Avoid_: review 1, review 2, second review, covered review

**Manual checklist**:
The run's points to try after implementation, each a **checklist point**: an action and its expected result. A tick on a checklist point is the user's personal reminder, not verification evidence.
_Avoid_: personal checklist, manual point, verification checklist

**Explicit choice**:
A skill that fills a phase because the user named it in the request, prefers it in `preferences.yaml`, or the project declares it. It needs no selection.
_Avoid_: default, override

**Remembered selection**:
The skill that filled a phase in the project's last run whose step for that phase was done, reused until it expires ([ADR 0005](docs/adr/0005-decided-phases-skip-selection.md)).
_Avoid_: cache, memory, last choice

**Decided phase**:
A phase filled by an explicit choice or a remembered selection, so no candidate is read for it. Every other phase goes through selection.
_Avoid_: settled phase (settled already describes a low-risk ticket), locked phase
