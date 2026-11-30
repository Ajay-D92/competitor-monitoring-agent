# Architecture

Twenty-two nodes across three phases. Two triggers merge into one pipeline. The LLM is called exactly once, near the end.

## Full flow

```mermaid
flowchart TD
    A[Chat Trigger] --> P
    B[Weekly Schedule<br/>Monday 6am] --> C[Emit Categories<br/>4 categories fan-out]
    C --> P[Input Parser]
    P --> V{Category Validator}
    V -->|invalid| E[Error Response]
    V -->|valid| W[Fetch Wayfair]
    V -->|valid| X[Fetch Amazon]
    V -->|valid| Y[Fetch Walmart]
    V -->|valid| Z[Fetch SerpAPI<br/>Google Trends]
    W --> WR[Reshape Wayfair]
    X --> XR[Reshape Amazon]
    Y --> YR[Reshape Walmart]
    Z --> ZR[Reshape Trends]
    WR --> M[Merge Retailer Items<br/>4 inputs]
    XR --> M
    YR --> M
    ZR --> M
    M --> AG[Aggregate + Snapshot<br/>medians, bands, confidence,<br/>write snapshot to static data]
    AG --> DF[Diff vs Last Run<br/>new/gone/price_moved/rating_moved]
    DF --> CG{Change Gate<br/>chat OR first_run<br/>OR material_change}
    CG -->|yes| AI[AI Decision<br/>single LLM call]
    CG -->|no, scheduled quiet run| NC[No Material Change<br/>one-line message]
    AI --> HTML[HTML Assembler<br/>decision callout + diff + bands +<br/>winner coloring + trends + evidence]
    OR[OpenRouter Chat Model] -.wired to.-> AI
```

## Phase breakdown

### Phase A — snapshot and decide (the base pipeline)

Chat Trigger → Input Parser → Category Validator → 3 retailer fetches → 3 reshape nodes → Merge → Aggregate + Snapshot → Diff vs Last Run → AI Decision → HTML Assembler → Download.

Produces a one-page decision report from a single chat message.

### Phase B — buyer-intent signal

Adds a fourth parallel branch: Fetch Google Trends → Reshape Trends → feeds into Merge and then into the Aggregate. The Decision prompt now has buyer-intent context alongside retailer data.

Originally planned as Reddit. Reddit's unauthenticated API returned 403 and the app-registration flow blocked us. Pivoted to SerpAPI's Google Trends endpoint — better data (rising + top search queries directly reflect buyer intent) and simpler auth.

### Phase C — scheduling and silence

Adds the Weekly Schedule trigger, the Emit Categories node (fans one weekly tick into four category items), and the Change Gate IF node. Scheduled runs with no material change short-circuit to the No Material Change node and never call the LLM.

Chat runs always call the LLM. Only scheduled runs can be silenced.

## Node-by-node

| # | Node | Type | Purpose |
|---|---|---|---|
| 1 | When chat message received | Chat Trigger | Entry for interactive runs |
| 2 | Weekly Schedule | Schedule Trigger | Entry for autonomous runs (Monday 6am) |
| 3 | Emit Categories | Code | Fans one weekly tick into 4 category items |
| 4 | Input Parser | Code | Word-boundary regex, precedence, focus-keyword extraction |
| 5 | Category Validator | IF | Routes invalid categories to Error Response |
| 6 | Error Response | Code | Chat-friendly error message for invalid input |
| 7 | Fetch Wayfair Products | HTTP | Retry 3x, continue on error |
| 8 | Fetch Amazon Products | HTTP | Retry 3x, continue on error |
| 9 | Fetch Walmart Products | HTTP | Retry 3x, continue on error |
| 10 | Fetch Google Trends | HTTP | SerpAPI, single key in query param |
| 11 | Reshape Wayfair Response | Code | Weighted-sort by rating × reviews, preserve API fields |
| 12 | Reshape Amazon Response | Code | Same as Wayfair |
| 13 | Reshape Walmart Response | Code | Same as Wayfair + strip "variant on" prefix from names |
| 14 | Reshape Trends | Code | Extract rising + top queries from SerpAPI response |
| 15 | Merge Retailer Items | Merge | 4-input append |
| 16 | Aggregate + Snapshot | Code | Compute medians, band distribution, confidence, write snapshot to workflow static data |
| 17 | Diff vs Last Run | Code | Compare current snapshot to previous; emit new/gone/price_moved/rating_moved |
| 18 | Change Gate | IF | Short-circuit silent scheduled runs |
| 19 | No Material Change | Code | One-line output for silent scheduled runs |
| 20 | AI Decision | LangChain Agent | The only LLM call; produces structured JSON |
| 21 | OpenRouter Chat Model | Chat Model | Wired to AI Decision as its model |
| 22 | HTML Assembler | Code | Renders the full styled report + emits binary for download |

## State management

Workflow static data (`$getWorkflowStaticData('global')`) stores one snapshot per category keyed as `snapshot_<categoryKey>`. Each snapshot contains:

- `taken_at` (ISO timestamp)
- `retailers.<wayfair|amazon|walmart>` — slimmed product arrays (url, name, price, rating, reviews)
- `summary` — medians, min/max, band distribution, top-weighted products

The Diff node compares current vs previous snapshots keyed by URL. New URLs = "new in top 10." URLs present in previous but absent in current = "dropped." URLs in both with >5% price change = "price moved." URLs in both with >0.3 rating change = "rating moved."

## HTTP integrations

| API | Endpoint | Auth | Rate |
|---|---|---|---|
| Course products API | `http://34.196.186.128:8000/api/products/<retailer>` | None | 30s timeout, 3 retries |
| SerpAPI Google Trends | `https://serpapi.com/search?engine=google_trends&data_type=RELATED_QUERIES` | API key in query param | 25s timeout, 2 retries |
| OpenRouter | Routed via n8n's OpenRouter Chat Model node | Credential on node | Model-dependent |

## Why this shape

The pipeline follows one principle: **compute everything deterministic in code, then hand the LLM a finished data object and ask for one structured output**. The AI Decision node sits late in the flow because by the time it runs, every number it could cite has been computed and verified.

See `llm-reflection.md` for the detailed thinking on why the LLM participates where it does.
