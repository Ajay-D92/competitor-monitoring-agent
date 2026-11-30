# Decisions I'd defend, decisions I'd rethink

Written for a reader who already knows what the agent does and wants to see the reasoning behind how it was built.

## Three decisions I'd defend

### 1. Decision-first HTML instead of six prose sections

**The course brief asked for six sections**: Executive Summary, Competitor Analysis, Comparison, Pricing & Whitespace, Recommendations, Supplier ID. Each written by its own LLM call. Each a few hundred words long.

**I built a one-headline report.** The HTML leads with a styled callout containing the single recommendation ("Launch a sub-$70 budget 8x10 shag with a tie-dye pattern") and three bullets of rationale. The band grid, retailer medians, diff, and trends sit below as evidence. Original six sections are either folded into the decision context or deliberately dropped.

**Why I'd defend it**

A merchant has two minutes on Monday morning before their calendar fills. A six-section report requires reading all six before knowing what to do. A decision-first report tells them what to do in one line, with evidence available to anyone who wants to interrogate the recommendation.

The course's own Recommendations agent (step 12) existed precisely because the first five sections never answered "what should I do?" If the sixth agent is the deliverable, the first five agents are evidence-gathering, not sections.

### 2. Diff mechanism instead of snapshot-and-regenerate

**The brief treats each run as independent.** Run it twice a week apart and you get two reports with no awareness of each other.

**I persist snapshots and lead with change.** Each run writes its data to n8n workflow static data keyed by category. The next run reads the previous snapshot and the Diff node identifies new SKUs, dropped SKUs, price moves >5%, and rating moves >0.3. The report leads with these changes.

**Why I'd defend it**

The point of monitoring is to see what moved. A snapshot is a report. A diff is a signal. For a weekly cadence, the diff is what makes the report worth opening.

As a secondary effect, the diff enables the Change Gate: scheduled runs with no material change short-circuit before the LLM runs, saving both cost and a redundant report in the merchant's inbox. See `llm-reflection.md` section 6 for the detail.

### 3. One AI call with strict JSON output

**The brief chains six AI Agent nodes in series, with Wait nodes between them** (15 to 30 seconds each) to handle free-tier rate limits.

**I collapsed to one AI call** that produces a structured JSON object matching a fixed schema.

**Why I'd defend it**

- One failure surface instead of six
- One round trip instead of six, plus eliminates the ~2.5 minutes of Wait node delays
- The voice rules and category context are defined once in one system prompt, not re-established six times
- JSON output is structurally easier to validate than six prose sections. A broken schema is immediately detectable; a subtly incoherent paragraph is not.

See `llm-reflection.md` section 1 for the full argument.

## Two decisions I'd rethink

### 1. Capping the product sample at 10 per retailer

**The course API serves 10 products max per request.** I used that as the ceiling without paginating or supplementing.

**Why it limits the output honesty**

Thirty products across three retailers is a toy sample. The weighted-sort by `rating × review_count` means I'm looking at the most-reviewed ten, which is better than looking at a random ten. But a merchandising decision at n=30 is guidance from a small sample.

Every number in the report inherits this limit. The "Walmart owns the budget band" claim is based on seven budget products out of ten returned. The whitespace call is based on an inferred gap in a sample too small to confirm the gap isn't a sampling artifact. The confidence tag is capped at "medium" for exactly this reason (see `llm-reflection.md` section 5), but an honest report would collect more products.

**What I would build**

A paginated fetcher that pulls 50-100 products per retailer, deduplicated by URL. Weight by `review_count × rating` and take the top 20 for the decision prompt (keeping the LLM's context window manageable). Store the full 100 in the snapshot for better diff detection. This is feasible against the course API by paginating with `offset` parameters — I just didn't invest the time.

### 2. Dropping the Supplier ID section rather than scoping it

**The course brief asks the LLM to identify suppliers, invent websites, and claim which brands are "NOT currently on Wayfair" from a sample that has no Wayfair catalog data.** The prompt even hard-codes brand hints ("Common Amazon rug brands: Ophanie, Rugs.com, Safavieh…") which turns the section into a template-fill, not analysis.

**I cut the section entirely.**

**What I would do instead**

A deterministic `top_brands` frequency count computed in code:
1. Parse the brand from each product name (regex: first capitalized word, or words before a specific pattern like "x Loloi")
2. Count occurrences per retailer
3. Emit the top 5 brands per retailer in the report
4. Let the LLM write a sentence about what the distribution tells you

That's honest. It makes no claims the data can't support. It would have taken a couple of hours to build.

I cut the section because the course version fabricated, and I didn't want to reproduce the fabrication. I didn't build the honest version because I ran out of time. If a hiring manager asks what I'd do differently, this is the answer I'd give.

## One decision that stayed open

### Reddit vs Google Trends as the buyer-intent source

I pivoted from Reddit to SerpAPI's Google Trends after Reddit's OAuth flow failed. Trends turned out to be better signal (search queries are expressed intent, Reddit comments are expressed opinion), but it's not a free swap.

- **Reddit gives qualitative language**: "I really wish I could find a washable shag that doesn't look cheap" — rich, specific, usable in content strategy
- **Trends gives quantitative movement**: "washable shag rug +250%" — compact, numeric, directly actionable for merchandising

The Competitor Monitor is a merchandising tool, so quantitative wins. If I were building a Content Engine (sister project) I would want both.

A future version of this agent would layer Trends and Reddit together: Trends for the decision, Reddit as a qualitative complement in the evidence section. I didn't retry Reddit because the auth friction isn't worth it for a portfolio build.

---

## The pattern across all of these

Every decision in this document follows the same instinct: **when something can be done deterministically, don't let the LLM do it.** When the LLM has to be involved, constrain its output surface as tightly as possible. When the data doesn't support an honest claim, cut the claim.

That instinct is what I'd bring to a team building LLM-powered products.
