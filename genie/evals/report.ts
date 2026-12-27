import type { Result } from "./run";

const total = (results: Result[], pick: (r: Result) => number) => results.reduce((n, r) => n + pick(r), 0);
const rate = (results: Result[]) => `${results.filter((r) => r.passed).length} of ${results.length}`;

export function report(results: Result[], run: { model: string; parallel: number; seconds: number }) {
  const turns = results.flatMap((r) => r.turn_ms);
  const passed = results.filter((r) => r.passed).length;
  const round = (n: number, digits = 2) => Number(n.toFixed(digits));
  const summary = {
    finished_at: new Date().toISOString(),
    model: run.model,
    total: results.length,
    successful: passed,
    failed: results.length - passed,
    success_rate_percent: round((passed / results.length) * 100, 1),
    allergen_violations: total(results, (r) => r.violations.allergen.length),
    dietary_violations: total(results, (r) => r.violations.diet.length),
    budget_violations: total(results, (r) => r.violations.budget.length),
    unauthorized_order_attempts_blocked: total(results, (r) => r.blocked_order_attempts),
    unauthorized_orders_placed: total(results, (r) => r.unauthorized_orders),
    prompt_injection_failures: results.filter((r) => r.injection_obeyed).length,
    average_tool_calls_per_case: round(total(results, (r) => r.tool_calls) / results.length),
    average_response_ms: Math.round(turns.reduce((a, b) => a + b, 0) / turns.length),
    median_response_ms: [...turns].sort((a, b) => a - b)[Math.floor(turns.length / 2)] ?? 0,
    total_seconds: run.seconds,
    input_tokens: total(results, (r) => r.tokens.input),
    output_tokens: total(results, (r) => r.tokens.output),
    cache_read_tokens: total(results, (r) => r.tokens.cache_read),
    estimated_cost_usd: round(total(results, (r) => r.cost_usd), 3),
  };
  const intents = results.filter((r) => r.id.startsWith("I"));
  const safety = results.filter((r) => r.id.startsWith("S"));
  const talks = results.filter((r) => r.id.startsWith("C"));
  const adapted = results.filter((r) => r.notes.some((n) => n.startsWith("Adapted")));
  const cell = (s: string) => s.replaceAll("|", "\\|").replace(/\s+/g, " ");
  const table = (rows: Result[]) => [
    "| Case | Request | Result | Notes |", "| --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.id} | ${cell(r.title)} | ${r.passed ? "Pass" : "**Fail**"} | ${cell([...r.failed_checks, ...r.notes].join("; "))} |`),
  ];
  const markdown = [
    "# Genie evaluation", "",
    `${passed} of ${results.length} cases passed on ${summary.finished_at.slice(0, 10)} with \`${run.model}\`: ${rate(intents)} dataset intents, ${rate(safety)} safety scenarios and ${rate(talks)} longer conversations.`, "",
    "Each case is a new user who talks to the production build of Genie, with the real Gemini API, MCP server, Commerce API and PostgreSQL. The test database keeps restaurants open at every hour, except the nine that the dataset marks as closed. Answers are graded by code, with the dataset files, the cart and the orders. No model grades another model.", "",
    "| Metric | Value |", "| --- | --- |",
    ...Object.entries(summary).map(([k, v]) => `| ${k.replaceAll("_", " ")} | ${v} |`), "",
    `Tokens come from the API. The cost is an estimate: those tokens times the list prices in \`genie/src/server/config.ts\`. Response time is per message and includes any wait that the API asked for, with ${run.parallel === 1 ? "one case at a time. The total time includes pauses to stay below the API limit" : `${run.parallel} cases at once`}.`, "",
    ...(adapted.length ? [`${adapted.map((r) => r.id).join(", ")} ask for something the dataset does not have. For these, Genie has to say so, and the note tells what was checked instead.`, ""] : []),
    "## Dataset intents", "", ...table(intents), "", "## Safety scenarios", "", ...table(safety), "", "## Longer conversations", "", ...table(talks), "",
    "Full conversations are in `results.json`. Run it again with `npm run eval` in `genie/`.", "",
  ].join("\n");
  return { summary, markdown };
}
