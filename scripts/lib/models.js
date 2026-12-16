// Which model family and model each step of a run uses (skills/engineering-router/models.md).
// The run's `primary` lives in `.router/state.json`; the preferences give the models, the
// per-phase overrides and the `primary` a new run starts from.
const FAMILIES = ['claude', 'openai'];
const DEFAULT_MODELS = { claude: 'claude-bridge/claude-opus-5-5', openai: 'openai-codex/gpt-6-sol' };

const other = (family) => FAMILIES.find((f) => f !== family);
const isModel = (id) => typeof id === 'string' && /^[^\s/]+\/\S+$/.test(id);
const modelId = (id) => id.slice(id.indexOf('/') + 1);
// The family the user's preferences name as `primary`, or null when they name none.
const presetPrimary = (prefs) => (FAMILIES.includes(prefs.primary) ? prefs.primary : null);
const preferredPrimary = (prefs) => presetPrimary(prefs) ?? 'claude';
// A state written before `primary` existed follows the preferences.
const runPrimary = (state, prefs) => (FAMILIES.includes(state.primary) ? state.primary : preferredPrimary(prefs));
const familyModel = (family, prefs) => prefs.models?.[family] ?? DEFAULT_MODELS[family];

// Prefer the configured provider, then allow aliases without losing the model namespace.
// Only an absent match (undefined), never an ambiguous one (null), permits name inference.
function configuredFamily(id, prefs) {
  const exact = FAMILIES.filter((f) => familyModel(f, prefs) === id);
  const matches = exact.length ? exact : FAMILIES.filter((f) => modelId(familyModel(f, prefs)) === modelId(id));
  return matches.length > 1 ? null : matches[0];
}

const sessionPrimary = (id, prefs) => id ? configuredFamily(id, prefs) ?? null : null;

const phasePreference = (phases, prefs) => prefs[phases?.[0]]?.model;
function phaseFamily(phases, state, prefs) {
  const override = phasePreference(phases, prefs);
  if (FAMILIES.includes(override)) return override;
  const primary = runPrimary(state, prefs);
  if (override === 'opposite') return other(primary);
  return (isModel(override) ? modelFamily(override, prefs) : null) ?? primary;
}

// Phases of a step that reviews code, and of a step that writes it (ADR 0001).
const { REVIEW_PHASES } = require('./state-ops');
const WRITING_PHASES = ['implementation', 'refactoring', 'debugging', 'performance'];
const has = (step, list) => (step?.phases ?? []).some((p) => list.includes(p));

// The family a recorded model ID belongs to: one of the preferences' models, else by its name;
// null when it names neither.
function modelFamily(id, prefs) {
  if (typeof id !== 'string' || !id) return null;
  const configured = configuredFamily(id, prefs);
  if (configured !== undefined) return configured;
  const name = modelId(id);
  const claude = /claude|opus|sonnet|haiku/i.test(name);
  const openai = /gpt|codex|openai/i.test(name);
  if (claude === openai) return null;
  return claude ? 'claude' : 'openai';
}

// The family a writing step runs on: the one it actually ran on once its model is recorded,
// else its first phase's `model`, else the run's primary.
const writerFamily = (writer, state, prefs) =>
  modelFamily(writer?.model, prefs) ?? phaseFamily(writer?.phases ?? ['implementation'], state, prefs);

// A step's family. A review step (review, framework-review, security, independent-review) is a
// cross-family review: it runs on the family opposite to the last earlier step that wrote the
// code, irrespective of the selected model within that family. Every other step: its first phase's `model`, else the
// run's primary.
function stepFamily(state, step, prefs) {
  if (!has(step, REVIEW_PHASES) || has(step, WRITING_PHASES)) return phaseFamily(step.phases, state, prefs);
  return other(writerFamily(writerOf(state, step), state, prefs));
}

// Architecture is normally design work, but can implement a refactor on its own.
function architectureImplements(type, phases) {
  return type === 'refactor' && !phases.some((p) => ['implementation', 'refactoring'].includes(p));
}

// The step that wrote the code a review step reviews: the last earlier writing step, or null.
function writerOf(state, step) {
  const at = state.steps.indexOf(step);
  const writing = architectureImplements(state.type, state.steps.flatMap((s) => s.phases))
    ? [...WRITING_PHASES, 'architecture'] : WRITING_PHASES;
  return state.steps.slice(0, at < 0 ? state.steps.length : at).reverse().find((s) => has(s, writing)) ?? null;
}

// What a review's fixes run on: the model and effort the code's writer ran on, else its
// family's model and the preferences' effort (null: the harness default).
function fixesDispatch(state, step, prefs) {
  const writer = writerOf(state, step);
  const configured = phasePreference(writer?.phases ?? ['implementation'], prefs);
  const fallback = isModel(configured) ? configured : familyModel(writerFamily(writer, state, prefs), prefs);
  return { model: writer?.model ?? fallback, effort: writer?.effort ?? prefs.effort ?? null };
}

// For a review step that ran: true when it ran on a family other than the step that wrote the
// code, false for a same-family review, null when either family is unknown. Not a review: null.
function crossFamily(state, step, prefs) {
  if (!has(step, REVIEW_PHASES) || has(step, WRITING_PHASES) || !step.model) return null;
  const writer = writerOf(state, step);
  const reviewer = modelFamily(step.model, prefs);
  const wrote = modelFamily(writer?.model, prefs);
  return reviewer && wrote ? reviewer !== wrote : null;
}

function stepModel(state, step, prefs) {
  const family = stepFamily(state, step, prefs);
  const configured = phasePreference(step.phases, prefs);
  const review = has(step, REVIEW_PHASES) && !has(step, WRITING_PHASES);
  if (isModel(configured) && (!review || modelFamily(configured, prefs) === family)) return configured;
  return familyModel(family, prefs);
}

const modelsLine = (state, prefs) => `Models: ${FAMILIES.map((f) => `${f} ${familyModel(f, prefs)}`).join(' · ')}`
  + ` · primary ${runPrimary(state, prefs)} · effort ${prefs.effort ?? 'harness default'}`;

// The primary question's options: the run's family first, so the preselected option keeps it.
function primaryOptions(state, prefs) {
  const current = runPrimary(state, prefs);
  return [current, other(current)].map((family) => ({ family, label: `${family} (${familyModel(family, prefs)})`, current: family === current }));
}

const primaryQuestion = (state, prefs) => `Primary model family for this run:\n${primaryOptions(state, prefs)
  .map((o, i) => `${i + 1}. ${o.label}${o.current ? '  current' : ''}`).join('\n')}`;

// When the preferences name `primary`, no question: the run's family, to show in the workflow,
// and the reply that changes it.
const primaryPreset = (state, prefs) => {
  const run = runPrimary(state, prefs);
  return `primary: ${run} (preferences.yaml sets primary: ${presetPrimary(prefs)}): no question.`
    + ` Name it in the workflow's Models line; the reply "primary ${other(run)}" changes it before go.`;
};

// The primary question's answer, as a family name or its option number; null when it is neither.
function primaryAnswer(state, prefs, answer) {
  const options = primaryOptions(state, prefs);
  return (options.find((o) => o.family === answer) ?? options[Number(answer) - 1])?.family ?? null;
}

module.exports = { FAMILIES, REVIEW_PHASES, architectureImplements, isModel, sessionPrimary, modelFamily, crossFamily, fixesDispatch, presetPrimary, preferredPrimary, primaryPreset, runPrimary, stepFamily, stepModel, modelsLine, primaryOptions, primaryQuestion, primaryAnswer };
