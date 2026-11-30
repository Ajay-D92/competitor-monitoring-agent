# Being critical about LLMs

The featured document in this repo. The rest of the agent — the retailer fetches, the diff mechanism, the HTML assembler — is standard engineering work. What makes this project worth reading is the deliberate restraint applied to where and how the LLM participates. This file explains that restraint.

I built this knowing I would publish it. I wanted the LLM thinking to be defensible under a skeptical technical interview, not glossed over with "I used an AI agent."

---

## The principle

**An LLM is one component in a pipeline, not the pipeline.** Every decision about what the LLM does in this agent followed from one question: *could code do this instead, and if so, would the result be more trustworthy?* In most cases the answer was yes. The LLM ended up with one job — producing a natural-language recommendation grounded in numbers that code had already computed and verified.

---

## Decisions that shaped the LLM's role

### 1. One AI call, not six

**The course brief asked for six AI Agent nodes** in series — one per report section (Executive Summary, Competitor Analysis, Comparison, Pricing & Whitespace, Recommendations, Supplier ID) — each separated by a Wait node (15 to 30 seconds) to avoid rate limits.

**I collapsed to one AI call.** The Decision agent reads the aggregated data (medians, band distribution, top-weighted products, diff since last run, Google Trends queries) and produces a single structured JSON object with six fields: `headline`, `rationale`, `cautions`, `whitespace`, `crowded_band`, `buyer_intent`.

**Why**

- Six calls is six times the model spend per run. At a weekly cadence × four categories, that compounds.
- Six calls is six independent failure surfaces. Any one node failing takes the whole report down. One call has one failure surface and one retry path.
- Six serial calls with Wait nodes between them means a report takes ~2.5 minutes of pure waiting. One call returns in seconds.
- Six prompts have to re-establish the voice rules, the category, the data context six times. One prompt establishes them once. The voice is more consistent because it is defined once.
- The course's own sixth agent — the Recommendations agent — exists to synthesize the first five sections. If synthesis is the deliverable, the first five sections are evidence, not sections. Collapsing them is honest.

**The trade-off I accepted**

The six-section format is familiar to stakeholders. A merchant might initially want the six sections because that's what the previous week's consulting deck looked like. I decided the clarity of one decision was worth the format friction. If a stakeholder needs the six sections, the deterministic analytics that feed the Decision agent are the same data a deterministic template could expand into prose — no second AI call needed.

### 2. Numbers come from code, not from the model

**Every count, every median, every band distribution, every top-5 ranking in the final report is computed in JavaScript in the Aggregate node.** The LLM sees the finished numbers and writes about them. It never computes them.

**Why**

LLMs are unreliable arithmetic engines. Ask one to count items in a JSON list of 30 and it will frequently miscount, especially when products have similar names or when the list wraps across token boundaries. Ask one to compute a median and it will approximate. Ask one to identify "the lowest-priced retailer" and it will pick the retailer whose name appears first in the list more often than it picks the actual lowest.

More importantly: deterministic numbers are auditable. When the HTML says Walmart's median is $51, I can trace that back to the code that computed it. If the LLM had computed the median, I'd be trusting the model to have done arithmetic correctly on the input tokens I sent it. The merchant should not have to trust that.

**The course version made this mistake explicitly.** The Comparison agent in the brief asks the LLM to "calculate actual averages from the product data" and "be objective — pick winner based on data, not bias." The agent being asked that is not the one that decides what's bias. The arithmetic belonged in code.

### 3. Model selection by output behaviour, not model marketing

**I burned through three models before finding one that worked.** Each failure taught me something about which model families are suited to structured-output agents and which are not.

**First attempt: `nvidia/nemotron-3.5-lightning:free`**

Returned `text: ""`, `finish_reason: "length"`, `completionTokens: 4096`. All 4096 output tokens consumed, nothing produced. Nemotron Lightning is a reasoning model — it allocates output budget to hidden chain-of-thought before producing visible text. On a prompt this size, the budget was exhausted before any JSON was written.

**Second attempt: `dots-studio/dots-3-note-preview:free`**

Same failure mode. `finish_reason: "length"`, `completionTokens: 9000`, `text: ""`. Again a reasoning model.

**Third attempt: `cohere/north-mini-code:free`**

Worked. Returned clean JSON in ~3,500 completion tokens with `finish_reason: "stop"`.

**The lesson that generalized**

Three fields from any LLM response tell you whether a model is suited to structured-output agents:

| Field | Healthy value | Unhealthy value |
|---|---|---|
| `finish_reason` | `"stop"` | `"length"` with empty text |
| `completionTokens` | significantly below `maxTokens` | pinned at or near `maxTokens` |
| `text` | parseable JSON | empty string or malformed |

If `finish_reason` is `"length"` and `text` is empty, the model is burning output tokens on hidden reasoning. Raising `maxTokens` does not help — it lets the model reason for longer and still produce nothing.

**The naming conventions that predict failure**

Model names with any of these fragments are usually reasoning models, unsuitable for cheap structured-output tasks: `lightning`, `thinking`, `reasoning`, `preview`, `nano-omni`, `o1`, `o3`, `qwq`. Model names with `instruct`, `-it`, `chat`, `code` are usually instruction-tuned and suitable.

I now check these three fields first on any new model before iterating on prompts.

### 4. The verbatim-quoting rule, enforced by grep

**The first "successful" output from the Content Engine (sister project) cited five specific percentages attributed to the uploaded P2 and P3 reports.** None of them existed in the source files. The LLM had fabricated every statistic and attached plausible-looking `P2 —` and `P3 —` prefixes to make them look sourced.

I grep'd 18 suspect numbers against the source. **0 of 18 appeared.** The agent was producing sophisticated-looking, strategically plausible, entirely fictional analysis.

**The fix was a hard rule in the prompt plus a verification pass:**

```
HARD RULE — VERBATIM QUOTING ONLY:
Every data_connection, every key_metrics.source, every belief_ladder.insight_cited,
and every competitive_angles.competitor_gap MUST be a verbatim substring from the
P2 or P3 text above. Copy the exact words from the input. Do not paraphrase.
Do not round numbers. Do not invent statistics. If no verbatim quote supports a
claim, cut the claim and produce fewer pieces.
```

After the rule, the model stopped citing numbers that didn't exist. Spot-checked three numbers from the next output against the source file — all three appeared verbatim.

**This applies to the Competitor Monitor too.** The Decision agent's `whitespace` and `crowded_band` fields reference specific price bands ("sub-$50 washable band") and specific SKUs. Those references trace back to numbers the Aggregate node computed in JavaScript. The LLM is free to describe what the numbers mean, not what the numbers are.

**Takeaway**

In any RAG-style or data-grounded LLM task, hallucination is not a model defect to be prompted around. It is a structural property that requires either (a) deterministic data provision + verbatim quoting rules, or (b) post-hoc verification. I use both.

### 5. The confidence tag that caps itself at "medium"

**The Aggregate node assigns one of two confidence values to every run: `low` or `medium`.** Never `high`. The cap is deliberate.

At n=30 products (10 per retailer × 3 retailers), no run is high-confidence regardless of how clean the data looks. Letting the agent produce `high` would teach the reader to trust the output more than the sample size justifies.

This is a small prompt-adjacent decision, but it matters because the LLM is instructed to cite the confidence tag in its `cautions` field. The output reads:

> Caution: Sample size is limited (n=30) and the top product is a tie-dye design; verify new SKU aligns with brand and category guidelines.

That caution came from the LLM reading the confidence tag that the code set. The LLM didn't decide the confidence was medium. Code did. The LLM only translated it into natural language.

This split — code decides what's true about the data, LLM decides how to say it — is the pattern I defend throughout this build.

### 6. The change gate: the LLM doesn't run if there's nothing to say

**Scheduled runs with no material change short-circuit before the AI node fires.** The IF node checks the diff output; if `is_scheduled === true` AND `is_first_run === false` AND `has_material_change === false`, the workflow routes to the "No Material Change" node (which emits a one-line "nothing to report" message) and skips the Decision agent entirely.

**Why this matters as a design decision**

LLM cost scales per run. If the agent runs weekly on 4 categories, that is 208 LLM calls per year. Most weeks, in most categories, nothing material changes. Running the LLM anyway wastes money and produces reports a merchant learns to ignore.

The change gate inverts the default. Silence is the product. The LLM only speaks when the data has moved.

Chat-triggered runs (where a user explicitly asked for a report) always invoke the LLM, change or no change. That's because the user asked. The gate respects user intent.

### 7. The JSON schema is strict, the prompt rules are stricter

**The Decision agent returns JSON matching a fixed schema.** This is standard. What matters is how the schema constrains the LLM's ability to be creative in unhelpful ways.

- `headline`: "<=12 words, imperative, specific — a product spec a buyer can act on"
- `rationale`: array of 2–3 bullets, each must cite a specific product name or number
- `cautions`: one sentence or empty string
- `whitespace`: must name a price band + attributes
- `crowded_band`: must name a price band
- `buyer_intent`: cites 1–2 queries from the Google Trends arrays

Plus three CONSISTENCY RULES added after the agent contradicted itself on an early run:

1. `headline` must propose a product in the band `whitespace` identifies, not `crowded_band`. If they contradict, rewrite until they align.
2. Frame recommendations as Wayfair actions (launch, source, reprice, bundle) — never "promote this competitor's product."
3. Verify the top product cited actually matches the category. If the name says "area rug" or "outdoor rug" and the category is shag, flag it in `cautions` and pick a different product.

These rules came from watching the first few runs produce internally inconsistent output. The agent would recommend a mid-band product, then say the mid band was saturated. Or it would recommend "promote this Rifle Paper Co. x Loloi rug" — a competitor's product Wayfair doesn't sell. The rules forced coherence.

**The meta-lesson**: schema enforces shape, rules enforce logic. Both are necessary. Shape alone will accept a self-contradictory recommendation that happens to parse as JSON.

---

## What the LLM is good for in this agent

After all that restraint, what does the LLM actually do?

1. **Translate numbers into language.** The Aggregate node knows Walmart's median is $51. The LLM knows how to say "Walmart owns the budget band" in a way that reads as merchandising advice rather than arithmetic.
2. **Synthesize across sources.** The LLM sees the retailer data AND the Google Trends queries AND the diff. It joins them into a single story (e.g. "rising search for *washable shag rug* + Walmart saturation in the budget band = the whitespace is premium washable").
3. **Hold the voice.** The system prompt defines Everyman + Sage archetype, banned phrases, headline structures. The LLM applies that voice consistently across runs.
4. **Produce the headline that compresses the recommendation.** Twelve words that tell a merchant what to do Monday. That is genuinely hard to do in deterministic code and genuinely easy for a well-prompted LLM.

That's the job. Everything else is code.

---

## Things I would not trust an LLM to do in this agent

Listed explicitly so the restraint is visible:

- Count products, compute medians, compute averages, compute price bands — **code does this**
- Decide which retailer has the lowest price — **code does this** (winner-coloring on the market shape table)
- Detect which products are new vs dropped vs price-moved vs rating-moved between runs — **code does this** (the Diff node)
- Decide whether a scheduled run has anything material to say — **code does this** (the Change Gate IF node)
- Assign a confidence tag — **code does this** (based on `n` and retailer coverage)
- Verify the category tagging of a product — **not fully solvable; the prompt asks the LLM to flag mismatches, but I treat its output as advisory, not authoritative**
- Identify suppliers from PDP scrapes — **I cut this section entirely rather than let the LLM fabricate it**

The Supplier ID cut is the sharpest example. The course brief asks the LLM to identify suppliers, invent websites, and claim which brands are "NOT currently on Wayfair" from a sample that has no Wayfair catalog data to compare against. There is no honest way for an LLM to do this task. I removed the section rather than ship fabricated content.

If I were asked to add brand analysis back, I would compute a deterministic `top_brands` frequency count from product names in code, then let the LLM write a sentence about it. Same pattern: code decides what's true, LLM decides how to say it.

---

## How this reflects what I'd bring to a team

Three specific things a hiring manager should take from this document:

1. **I treat LLMs as expensive, non-deterministic components to be minimized, not maximized.** Many engineers reach for an agent architecture first. I reach for code first, and the LLM gets what's left — the parts where language is the output, not arithmetic.

2. **I verify LLM claims against source data rather than trusting them.** The grep methodology in the verbatim-quoting section is the sharpest version of this. Any claim an LLM makes about data I provided should be a substring of that data. If it's not, the claim is suspect.

3. **I debug LLM failures by reading response metadata, not by prompt-iterating blindly.** The `finish_reason` + `completionTokens` check in decision 3 saved me hours of prompt engineering against models that were never going to work. Prompt problems and model-selection problems look identical from the output text alone. The metadata tells you which you have.

If you're reading this because you're evaluating me for an AI engineering role, the decisions in this document are the thinking I would bring to your LLM infrastructure.
