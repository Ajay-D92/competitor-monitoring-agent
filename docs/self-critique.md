# Self-critique of a sample output

A rendered report from this agent, graded against its own claims. Fifteen problems grouped by severity, followed by a list of every AI model and external tool that participated in building this.

The sample report under critique is `outputs/sample-report.html` — Area Rug category, Nov 3 2026, first-run baseline.

## Serious problems — would make a merchant distrust the report

### 1. Half the buyer-intent signal is about cleaning services, not purchase intent

The RISING queries panel contains:

- `area rug cleaning services near me` +300%
- `area rug cleaning services` +300%
- `rug cleaning near me` +250%
- `area rug cleaning near me` +250%

The TOP panel contains `area rug cleaning` 89.

Four of eight RISING queries and one of eight TOP queries are maintenance searches, not purchase searches. People searching "area rug cleaning near me" already own a rug. The Decision agent treated all queries as homogeneous demand signal and wrote "consumers want large, cleanable rugs." Cleaning queries do not say that.

**Fix:** a pre-LLM filter in Reshape Trends that drops queries matching `/cleaning|repair|service|near me|how to clean/i` before the agent sees them. Three lines of code.

### 2. `hotel booking` at +700% appears in the output

At the top of the RISING panel. Completely off-topic. The Google Trends API returned it as related to "area rug" (likely a SerpAPI quirk around shared seasonal search patterns), and the workflow passed it through unfiltered.

The Decision agent ignored it in the written interpretation. The reader still sees it at the top of the RISING panel.

**Fix:** an `on_topic` check. The test harness already specifies this behavior (`tests/test.js` asserts "queries that are not about the category are flagged on_topic false"). The specification exists; the implementation does not — see problem 15.

### 3. "No current Wayfair SKU combines wool content, machine-washable claim, and 8x10 sizing"

This is the single most dangerous sentence in the report. The agent sampled 10 Wayfair products. Wayfair stocks hundreds to thousands of area rugs. The claim is an absence assertion about the catalog based on 10 observations.

A merchant acting on this could source a SKU they already carry.

**Fix:** reword all absence claims as "unserved in this sample" rather than "unserved by Wayfair." Longer fix: integrate Wayfair's internal catalog so the comparison baseline is actually Wayfair, not just Wayfair's course-API sample. This is also the first item in `what-i-could-not-test.md`.

### 4. "Wool-blend" is synthesized, not sourced

The recommendation specifies "8x10 washable wool-blend rug." No product in the 30-product sample is wool or wool-blend. The agent pulled "wool" from the Trends query `wool area rug` (TOP score 57) and combined it with "washable" from retailer product titles.

The citations are honest. The composite is not. The verbatim rule in `llm-reflection.md` caught atomic hallucination — fake percentages with fake source tags. It did not catch this: two verbatim citations stitched into an attribute combination that appears in neither source.

**Fix:** a stricter prompt rule. Headline attributes must appear in both retailer data AND trends data. Single-source inferences become flagged hypotheses, not recommendations.

## Analytical problems — would make a smart reader skeptical

### 5. Rating average is unweighted by review volume

Wayfair ★4.63 and Walmart ★4.63 appear tied in the market-shape table. Walmart's top product (Nefoso Shag) has 9,300 reviews. Wayfair's top has 1,369. An unweighted average treats both equally.

### 6. Whitespace claim infers feature absence from product-name absence

The agent scanned product names for "wool," "washable," "8x10." A Wayfair rug named "Mercer41 Amaranta" could be wool; the name does not say. Absence of keyword is not absence of attribute.

### 7. Wayfair sample is half indoor/outdoor, not strictly area rugs

The Wayfair top-5 contains four indoor/outdoor products (Gauna, Floral Water Resistant, Rifle Paper Co. Perennial, Tatasha). Indoor/outdoor is a distinct SKU type with different materials, use cases, and price points. The agent treats them as homogeneous area-rug competitors.

### 8. Winner coloring is ambiguous

Wayfair's row shows red (`win-high`) because its median price is highest. Walmart's shows green (`win-low`). In merchandising, the highest median can mean premium positioning (good), not losing (bad). The color metaphor fits commodities and misleads on category strategy.

## UX problems — subtle trust erosion

### 9. Caution field misses the biggest limits

The actual caution says: "Sample n=30; no cost/margin data; wool-blend washability claims require supplier validation before commit." It does not mention: the 10-SKU Wayfair sample is 0.01-1% of Wayfair's actual catalog; the Trends mix includes cleaning services; the `on_topic` filter is not firing. The most likely sources of error are absent from the caution.

### 10. Headline reads confidently; hedging sits in the fine print

"Launch Wayfair-exclusive 8x10 washable wool-blend rug at $159 in modern neutrals" reads as a directive. The caution sits one line below. A screenshot of the headline travels; the caution does not.

### 11. $159 is specific without justification

The band is stated as $130-180. The agent picked $159 — middle-high — without saying why.

### 12. "Launch Wayfair-exclusive" — exclusivity is not a data signal

Exclusivity is a brand and sourcing lever. Nothing in competitor product scrapes supports choosing exclusivity over a standard multi-supplier SKU. The agent added it anyway.

## Structural problems — surface on real use

### 13. First-run artifact masks the agent's value proposition

"First run for this category — baseline captured. Diffs start next run." The diff mechanism is the single biggest design claim in `llm-reflection.md`. In this sample the diff section is empty. A reader cannot see what distinguishes this agent from a one-off scrape. A second-run sample would make the design visible.

### 14. No Wayfair catalog comparison means every whitespace is comparator-relative

Every "whitespace" the agent names is really "unfilled by Amazon + Walmart in this sample." Wayfair's own catalog is the missing ground truth. Until that integrates, every recommendation carries a trailing asterisk the report does not display.

### 15. `on_topic` filter exists in tests but not in production code

The test in `tests/test.js` asserts: *"Google Trends queries that are not about the category are flagged on_topic false, and the rule is stated."* The test checks a spec. The reshape pipeline does not implement it. "Hotel booking" would not have reached the LLM or the reader if the specified filter were running.

A test suite that specifies behavior the code does not implement is a quality gap. On a real codebase, this would kill trust.

## What this critique argues about the agent

The verbatim-quoting rule in `llm-reflection.md` stops the agent from inventing percentages with fake source tags, but it does not stop composite hallucination. Problem 4 is the clearest case: "wool" and "washable" are both verbatim in the source data, and the agent stitched them into "wool-blend washable" — an attribute combination that appears nowhere in the sample. A future guardrail needs to constrain synthesis, not just citation.

Problem 15 surfaces a second kind of failure. The `on_topic` filter for off-topic Trends queries exists as a test assertion and as a claim in the LLM reflection, but it does not exist in the running pipeline. A guardrail that is documented but not executed is worse than no guardrail, because it misleads whoever audits the code.

Together the two problems describe the shape of LLM distrust engineering more honestly than the rest of the repo does. Output can be data-grounded in its atoms and still wrong in its conclusions. Guardrails that get tested but never run are an audit surface, not a safety surface. The next iteration of the agent has to address both.

## Fix order if I had another day

1. Build the `on_topic` filter into Reshape Trends. Run it before the LLM sees queries. Strip service queries, off-topic queries, brand-only queries.
2. Add a prompt rule: headline attributes must appear in both retailer data AND trends data. Flag single-source inferences as hypotheses.
3. Reword all absence claims as "unserved in this sample," not "unserved by Wayfair."
4. Weight rating averages by review count.
5. Flag indoor/outdoor products as a distinct subcategory in reshape. Let the merchant filter them.
6. Remove the red/green value implication from winner-coloring. Use neutral coloring for price position.
7. Expand the caution field: sample as fraction of catalog, Trends noise level, retailer sample composition.

Six of seven are code changes in nodes already built. Day's work. The seventh (sample-as-fraction-of-catalog) needs the Wayfair catalog integration that this project does not have.

---

## AI models and external tools used in this build

The portfolio reads better if the stack is visible. This section names every service that participated, including the ones that failed.

### Data layer — scraping and provision

| Tool | Role | Note |
|---|---|---|
| Course Products API (`http://34.196.186.128:8000`) | Serves Wayfair/Amazon/Walmart product listings | Provided by coursework. Caps at 10 products per retailer per request. The 10-product cap is the structural constraint behind most problems in the critique above. |
| SerpAPI (Google Trends endpoint) | Buyer-intent queries | Free tier 100 searches/month. Does not filter off-topic queries. The `hotel booking +700%` problem traces here. |
| Reddit API | Attempted buyer-signal source | Unauthenticated endpoint returned 403. OAuth app-registration flow blocked. Pivoted to SerpAPI. |
| Wayback Machine (`web.archive.org`) | Read Wayfair's Ideas & Advice hub for brand voice | The live site has Cloudflare bot protection. Six real editorial headlines pulled via the archive and used as the voice-spec source. |

### LLMs — models I tried, in order

| Model | Routed via | Outcome | What it taught |
|---|---|---|---|
| `nvidia/nemotron-3.5-lightning:free` | OpenRouter | `finish_reason: "length"`, 4096 tokens burned on hidden reasoning, zero visible output | First encounter with the reasoning-model failure. Established the three-field diagnostic in `failure-modes.md`. |
| `cohere/north-mini-code:free` | OpenRouter | Worked. Clean JSON. | First working model. Default while debugging the pipeline. |
| `dots-studio/dots-3-note-preview:free` | OpenRouter | Same failure as Nemotron Lightning. 9000 tokens burned, empty output. | Confirmed the pattern. Taught me to read model names for danger signals: `-preview`, `-reasoning`, `lightning`. |
| `google/gemma-4-26b-a4b-it:free` | OpenRouter | Worked on short prompts. Truncated on longer schema. | Taught me free-tier models have hard per-request output caps that override `maxTokens`. |
| `google/gemma-4-31b-it:free` | OpenRouter | Worked. Clean output. | Became a reliable fallback. |
| `nvidia/nemotron-3-ultra-550b-a55b:free` | OpenRouter | Produced the final shipped output. ~3,500 completion tokens, `finish_reason: "stop"`. | Despite the Nemotron name, this is an output model, not a reasoning variant. Taught me not to assume models in a family share behavior. |
| `mistralai/mistral-large-latest` | Mistral Cloud | Listed in the Project 4 engineer's template; not used in this agent | Would have required paid Mistral credits. |
| `claude-haiku-5-5` | Anthropic API | My final working config | Reliable, but API-paid rather than free-tier. |

Seven models tried, two settled on. The portfolio shows the working ones. The honest story is that most failed. The diagnostic patterns came from the failures.

### Development tools — the AI that helped build the AI

| Tool | Role |
|---|---|
| Claude Code (Anthropic) | This build conversation. Prompt iteration, debugging, architectural decisions, documentation drafting, test harness writing. All code and prose authored collaboratively with a human-in-the-loop. |
| n8n | The workflow runtime. Not AI. The platform that hosts the agent. |
| Node.js | Test harness in `tests/test.js`. Standalone validation of Code-node logic without n8n running. |

### Three observations the tool list makes visible

**I tried seven LLMs before settling on two.** The portfolio shows the working ones; most failed. The three-field diagnostic in `failure-modes.md` came from the models that failed, not the ones that worked.

**Most of the stack is free-tier experimental.** SerpAPI free tier, OpenRouter free tier, course products API. None of this is production-grade. The `hotel booking +700%` problem traces to SerpAPI's uncurated free-tier query mix. A paid integration with topic filtering would shrink the problem. The current stack is a demo stack, and the critique above names the implications.

**The Reddit-to-SerpAPI pivot was a tool constraint, not a design choice.** A cleaner version of the story is "I chose Trends for quantitative signal." The honest version is "Reddit blocked me, so I shipped Trends." The tool inventory makes both visible.
