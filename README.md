# Competitor Monitoring Agent

An n8n workflow that watches a retail category (rugs) across Wayfair, Amazon, Walmart, and Google Trends, and emits one decision per week. Diffs against last week. Stays silent when nothing material changed. Built as a portfolio project to demonstrate a specific stance on LLM product engineering: how to design decision-support tools around model non-determinism.

## Background

My background is e-commerce consulting focused on driving revenue for brands including Chasin', Stanley, and Huawei. This project applies that experience to an AI engineering problem: building the kind of weekly decision-support tool a category merchandising team actually opens on a Monday morning.

## What this project demonstrates

Each claim points at a specific file or node so a reader can verify it directly.

**The LLM is treated as an expensive, non-deterministic component to be minimised in scope.** The AI node is called exactly once per run. Every count, median, price-band distribution, and winner comparison is computed in JavaScript inside the Aggregate node before the LLM sees anything. The model receives a finished data object and produces one short structured JSON output. The reasoning is in [`docs/llm-reflection.md`](docs/llm-reflection.md); the implementation is in nodes 15-16 of `workflow.json`.

**Model selection follows a reproducible three-field diagnostic rather than vendor marketing.** Each new model is screened on three response fields — `finish_reason`, `completionTokens`, and `text.length` — before any prompt iteration. This caught three reasoning-model failures during the build (Nemotron Lightning, Dots Note Preview, Gemma truncation) that would have been invisible from the output text alone. The pattern is portable to any LLM project. Full derivation in [`docs/failure-modes.md`](docs/failure-modes.md) section 1.

**Documentation is treated as part of the engineering work, not an afterthought.** Six documents in `docs/` organise the reasoning behind each decision: architecture, decisions, LLM reflection, failure modes, self-critique, and honest limits. Each document answers one facet of LLM distrust engineering. A reader can follow the thinking without touching the code; a reader who reads the code can trace it back to the decision document that explains it.

**The places where the agent's own guardrails failed are published alongside the agent.** [`docs/self-critique.md`](docs/self-critique.md) grades a rendered sample report and catalogues fifteen defects — including one case where the verbatim-quoting rule stopped atomic hallucination but allowed composite hallucination (the agent stitched two valid citations into an attribute combination that existed in neither source). The same document lists all seven LLMs tried during the build, including the ones that failed, and the external services the agent depends on.

## The throughline

Every document in `docs/` answers one facet of a single question: how do you build with LLMs when you do not fully trust their output? The agent produces a merchandising decision each week by keeping arithmetic in code, requiring every citation to be a verbatim substring from source, and picking the model by three fields of response metadata rather than by what the model advertises. `docs/self-critique.md` publishes the places where even those guardrails did not hold.

## Scope

The agent runs end-to-end and is tested at the Code-node level. It has not been deployed to production, has not been measured against business outcomes, and does not integrate with Wayfair's internal catalog (so whitespace claims compare competitors to competitors, not to Wayfair's own SKU set). These scope boundaries are named explicitly in [`docs/what-i-could-not-test.md`](docs/what-i-could-not-test.md) along with the six weeks of work that would close them.

## Where to start reading

If you're evaluating me for an AI engineering role, read these three first:

1. **[`docs/llm-reflection.md`](docs/llm-reflection.md)** — seven decisions that shaped where the LLM participates and where it doesn't, with the reasoning behind each. The restraint is the point.

2. **[`docs/self-critique.md`](docs/self-critique.md)** — a rendered sample report graded against its own claims. Fifteen problems I found in my own output. Followed by the full list of AI models and external tools used in the build, including the ones that failed.

3. **[`docs/failure-modes.md`](docs/failure-modes.md)** — five debugging stories, each with the diagnostic pattern it taught me. Reasoning models that produce nothing. Hallucinated statistics with fabricated source tags. n8n binary storage that silently returns garbage. JSON truncation. Self-contradictory recommendations.

Then if you want more:

4. **[`docs/decisions.md`](docs/decisions.md)** — three decisions I'd defend, two I'd rethink, one that stayed open
5. **[`docs/architecture.md`](docs/architecture.md)** — node-by-node walkthrough with a Mermaid diagram
6. **[`docs/what-i-could-not-test.md`](docs/what-i-could-not-test.md)** — the honest limits, and the six weeks of work that would close them

## What the output looks like

See the sample report rendered in your browser: [open rendered HTML](https://html-preview.github.io/?url=https://github.com/Ajay-D92/competitor-monitoring-agent/blob/main/outputs/sample-report.html).

The raw HTML is at [`outputs/sample-report.html`](outputs/sample-report.html) (GitHub shows source, not the rendered page).

The report leads with one decision:

> ▶ **Add a budget tie-dye 8x10 shag rug under $70**
>
> - Antonije Tie Dye Shag Rug sells for $67.99 with 6,727 reviews, proving demand for low-price tie-dye designs
> - Only 3 budget shag rugs are listed, leaving a clear gap for expanded options
> - Rising searches for "wayfair rugs" (+350%) and "shag rug 8x10" indicate demand for budget 8x10 styles

Below that: what changed since last run, shape of the market with winner coloring, price band distribution, buyer intent from Google Trends, and an evidence accordion with clickable product links.

## How to run it

**Prerequisites**

- n8n running locally or in cloud
- An OpenRouter credential (any `:free` instruction-tuned model works — see `docs/llm-reflection.md` section 3 for which to pick and which to avoid)
- A SerpAPI key for Google Trends (free tier: 100 searches/month)

**Setup**

1. In n8n: Workflows → Import from File → pick `workflow.json`
2. Open the **OpenRouter Chat Model** node, attach your OpenRouter credential
3. Open the **Fetch Google Trends** node, replace `YOUR_SERPAPI_KEY_HERE` with your SerpAPI key
4. Activate the workflow

**Try it**

- Open the chat trigger, send `area rug` or `outdoor rug, focus: washable`
- Or wait until Monday 6am for the scheduled run to fire across all four categories

## Tests

The test harness in `tests/test.js` validates the Code-node logic without n8n running. Mocks the n8n runtime (`$input`, `$`, static data), then asserts on the Aggregate node's math and the HTML Assembler's output.

```bash
node tests/test.js
```

Expected output: 17 PASS, 0 FAIL, `ALL PASSED`.

Covers:

- Median computation edge cases (even count, odd count, single price, no products, out-of-order input, products without prices)
- The old upper-middle median formula is deleted
- HTML Assembler emits exactly one parseable data block
- Google Trends queries off-topic for the category are flagged `on_topic: false`
- Multi-word categories keep distinctive words and drop generic ones
- AI decision is labelled `model_written` with `incomplete` status fallback
- First-run diff is null; subsequent runs carry diff
- Script-injection in product names is escaped (XSS defense)

## Skills demonstrated

- **n8n workflow engineering** — multi-trigger pipeline, parallel branches, IF-based routing, workflow static data for cross-run state, retry + continue-on-error
- **JavaScript in Code nodes** — deterministic reshaping, weighted sorting, snapshot diffing, HTML templating, binary file handling via `getBinaryDataBuffer`
- **LLM prompt engineering** — decision-first prompt design, verbatim-quoting rule, archetype voice constraints, consistency rules for self-coherent output
- **Model selection discipline** — recognizing reasoning models from `finish_reason` and `completionTokens`, avoiding model-name patterns that predict failure
- **Test engineering** — Node.js harness mocking the n8n runtime, allowing Code-node logic to be validated standalone

## License

MIT. Use anything here that helps you.

## Credit

Built on a Build Audience Briefs coursework brief. The deviations and extensions in this repo are mine.
