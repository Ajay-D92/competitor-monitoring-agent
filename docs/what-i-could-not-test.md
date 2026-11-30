# What I could not test

The honest limit of this work. Published so the portfolio doesn't claim validation it never had.

## No merchant used this

Neither the chat interface nor the scheduled version was put in front of a Wayfair category merchant. Every decision this agent recommends is directionally defensible — the data citations are real, the voice is on-brand, the archetype is coherent — but a merchant's reaction is the only test that matters, and I didn't run it.

If a merchant had read the Shag Rug sample output, their first question would probably be: *"We stock 400 shag SKUs, not 10. How do I know your 'launch a sub-$70 budget 8x10' call isn't just advising me to stock something I already have?"* The agent cannot answer that question because it has no visibility into Wayfair's own catalog. Which is the next limit.

## No Wayfair internal catalog comparison

The whitespace claims in the output compare Amazon to Walmart. The "crowded band" is crowded on Amazon or Walmart. The gap is a gap between Amazon and Walmart.

But the merchant's actual question is: *"Is this a gap in **our** catalog?"* I can't answer that without Wayfair's own product data, which I don't have. Every "whitespace" call in the output should be read as "unserved by the two mass-retail competitors in our sample" — not "unserved by the category."

This is the biggest honest gap in the project. A production version would require integration with Wayfair's product API. That's a few days of work given access.

## No business-outcome measurement

I don't know if the Shag Rug recommendation ("Launch a sub-$70 budget 8x10 with a tie-dye pattern") would sell. Weighted-rank evidence says tie-dye is proven at that price point (Antonije Tie Dye Shag, 6,727 reviews, 4.3★). But "proven by one competitor's success" and "will succeed for Wayfair" are not the same claim.

The feedback loop a production version needs:
- Did the agent's recommendation get adopted?
- If yes, did it sell?
- If no, which assumption in the recommendation turned out to be wrong?

Without that loop, the agent can produce a hundred recommendations and never learn whether its reasoning holds.

## No multi-week diff validation

The silent-weeks design (scheduled runs with no material change produce no report) assumes most weeks are quiet. I ran two consecutive runs on Shag Rug a week apart. The diff detected 3 new SKUs and 2 price moves — enough that the Change Gate fired and the report ran.

That's one data point. The assumption that most weeks are quiet is extrapolated from how retail usually behaves, not from running the agent for twelve weeks and measuring. A real cadence test would run four categories for a quarter and check what fraction of 48 possible reports actually surfaced (vs. were silent).

Plausibly: 30-40% of runs would surface. If it's 90%, the silence design is broken and the merchant is still getting flooded. If it's 2%, the thresholds are too conservative and real signals are being filtered out.

## No production operations

- **No cost tracking.** Running weekly × 4 categories × 52 weeks is 208 LLM calls per year. At free-tier models that's zero. At paid Sonnet it's a few dollars. Neither is monitored.
- **No uptime monitoring.** If the course API or SerpAPI goes down for a week, the scheduled runs silently produce empty output. Nothing alerts.
- **No failure recovery.** If a retailer fetch 429s three times and gives up, that retailer is simply absent from the report. The report still renders, flagged in the data-availability section, but there's no automated retry at a later time.
- **No credential rotation.** SerpAPI key is in the workflow. Rotation is manual.

A production deployment would add all of these. They don't exist here because this is a portfolio artifact, not a product.

## Voice spec from a very small sample

The Content Engine (sister project) uses a voice spec extracted from six Wayfair editorial headlines. The Competitor Monitor's voice rules — spine words, banned phrases, Everyman + Sage archetype — came from the same source. Six headlines is enough to extract shape; it's not enough to resolve edge cases.

A real voice spec would include 50-100 examples across email, social, product pages, and paid campaigns. I don't have that. If the agent produces a recommendation whose tone is subtly off from how Wayfair actually writes, the spec is the reason.

## What happens when the data is thin

The agent's output honestly flags confidence as "low" when fewer than 20 products total come back across retailers, or when fewer than 2 of 3 retailers hit the minimum. In those cases the recommendation becomes harder to trust — but the agent still produces one.

A stricter version would refuse. Something like: *"n=14, retailer coverage incomplete, recommendation suppressed; try again next week or check the data source."* I didn't build that. The current agent trusts the merchant to read the confidence tag. A real merchant may or may not.

## The six weeks of work that would close these gaps

If I were hired to turn this from a portfolio artifact into a production tool, here's roughly the sequence:

**Week 1**: Wayfair catalog integration. The whitespace claims become honest the moment they can compare to Wayfair's own SKUs.

**Week 2**: Pagination and sample depth. 100 products per retailer, deduped, with the diff tracking URL-level changes across the full set rather than the top 10.

**Week 3**: Production operations. Cost tracking, uptime monitoring, failure alerting, credential rotation.

**Week 4**: Cadence validation. Run for four weeks across all four categories. Measure what fraction of runs produce material output. Tune the Change Gate thresholds.

**Week 5**: Voice spec expansion. Pull 100+ real Wayfair examples across formats. Rebuild the voice rules against the larger sample.

**Week 6**: The feedback loop. Instrument the recommendations so adoption and outcome can be measured. This is the most important week and the hardest.

Six weeks turns a demo into a tool. The demo exists; the tool doesn't.

---

Publishing this honestly, rather than papering over the gaps, is the point of this document. Any portfolio project that claims to have been "tested in production" without this list of asterisks is making claims it can't support.
