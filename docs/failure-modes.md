# Failure modes and debugging

Written in the past tense because these actually happened during the build. Each one taught me something I now use as a diagnostic pattern.

## 1. The reasoning model that produced nothing

**Symptom:** AI Decision node returned `text: ""`. No error. Just empty output.

**Metadata:**
```json
{
  "finish_reason": "length",
  "completionTokens": 4096,
  "model_name": "nvidia/nemotron-3.5-lightning:free"
}
```

**Diagnosis**

The model consumed its entire output budget (4096 tokens) but produced zero visible text. That pattern means the model allocated tokens to hidden reasoning (chain-of-thought) before writing any JSON. Nemotron Lightning is a reasoning model, not an instruction-tuned output model.

Raising `maxTokens` doesn't fix this. It lets the model reason for longer and still produce nothing. The fix is swapping to a model that doesn't reason internally.

**What I now check first for any new model**

Three fields from the first response tell you if a model will work for structured-output agents:

- `finish_reason: "stop"` ✓ (not `"length"`)
- `completionTokens` well under `maxTokens` ✓ (not pinned at the ceiling)
- `text` contains parseable JSON ✓ (not empty)

If any of these fail the first time, swap models before iterating on the prompt. Prompt engineering can't rescue a reasoning model's token-budget behavior.

**Model name patterns that predict reasoning behavior**

| Avoid (reasoning) | Prefer (output) |
|---|---|
| `lightning`, `thinking`, `reasoning`, `preview`, `qwq`, `o1`, `o3`, `nano-omni` | `instruct`, `-it`, `chat`, `code` |

The second time I hit this (with `dots-studio/dots-3-note-preview:free`) I recognized the pattern from the same three fields and swapped immediately. Saved an hour.

## 2. Hallucinated statistics with fabricated source tags

**Symptom:** The Content Engine (sister project; same debugging methodology applies here) produced an output that cited "28% YoY growth" and "42% cart abandonment from overwhelm," both attributed to the uploaded P2 market analysis report.

**Diagnosis**

I grep'd the actual P2 HTML file:

```bash
for n in "28%" "42%" "67%" "3.2x" "58%" "73%"; do
    printf "%-6s " "$n"
    grep -c -F "$n" area_rug_trend_report_2026-10-28.html
done

28%     0
42%     0
67%     0
3.2x    0
58%     0
73%     0
```

**Zero of six fabricated numbers appeared in the source.** The agent had invented each statistic and attached plausible `P2 —` prefixes to make them look sourced.

**The lesson**

Hallucination in LLM outputs is not a model defect to prompt around. It is a structural property of autoregressive text generation. When a model is asked to produce content that matches a schema, and the schema includes a "cite a source" field, the model will fill that field whether or not it has a source. Prompt tuning alone will not reliably prevent this.

**Three-part fix**

- Prompt hard rule: *every data_connection MUST be a verbatim substring from the input text*
- Schema fallback: *if source material is empty, refuse to produce content and say so*
- Verification: grep output numbers against source file before trusting any run

The fix held. The next run cited `12.44% CAGR`, `$62.90B market size`, and `702 days`. All three appeared verbatim in the source. The verbatim rule plus grep methodology now ships with any LLM agent I build that claims to be data-grounded.

## 3. File uploads that never reached the LLM

**Symptom:** The Content Engine's first "successful" run had `positioning_echo: "P2 and P3 source data were not provided in the input"`. But the uploads clearly succeeded — the form submitted without error.

**Diagnosis**

Added a `_debug` block to the Extract Files node's output:

```javascript
_debug: {
  p2_raw_bytes: p2Raw.length,
  p3_raw_bytes: p3Raw.length,
  binary_keys: Object.keys(binary),
  json_keys: Object.keys(form),
}
```

The output showed:

```json
{
  "p2_raw_bytes": 9,
  "p3_raw_bytes": 9,
  "binary_keys": ["P2_Market_Analysis_Report", "P3_Competitor_Analysis_Report"]
}
```

Nine bytes. The reader was only pulling nine bytes of garbled text (`"~)^+-zo"` when decoded). But the binary_keys array showed the files were present in `$input.binary`.

**Root cause**

n8n stores binary data in filesystem mode by default. The `binary[key].data` field returns a short filesystem reference ID, not the actual file content. My code was base64-decoding the reference ID as if it were the file, producing nine bytes of garbage.

**Fix**

```javascript
const buffer = await this.helpers.getBinaryDataBuffer(0, keyName);
return buffer.toString('utf8');
```

After the fix, `promptTokens` on the next LLM call jumped from 1,707 to 7,918 — the file content was now reaching the AI. That delta (~6,000 tokens for 24,000 characters of HTML) matched the math.

**The generalized pattern**

Any n8n Code node that reads uploaded files should use `this.helpers.getBinaryDataBuffer`, not `Buffer.from(binary[key].data, 'base64')`. The second pattern worked in older n8n versions when binary was stored inline; it silently returns garbage in newer versions with filesystem-mode storage.

## 4. JSON truncation mid-array

**Symptom:** Parse Content threw `Expected ',' or ']' after array element in JSON at position 13580`.

**Diagnosis**

Looked at the AI Content output. The model had produced ~3,500 completion tokens of mostly-valid JSON, then stopped mid-string:

```
"competitor_gap": "Wayfair's premium band ($100-160) wins on designer collabs
(Rifle Paper Co. x Loloi 4.7★, 338-420 reviews) but lacks washable wool —
```

The string is unclosed. The array is unclosed. The object is unclosed. Classic token-budget truncation.

`finish_reason: "length"` confirmed it.

**Why maxTokens didn't save me**

I had set `maxTokens: 9000`. The model used all 9000. Free-tier models on OpenRouter often have hard per-request caps that override whatever you set in `maxTokens` — Nemotron Ultra 550B appears to cap around 8K tokens on free tier regardless.

**Two-part fix**

**(a) Shrink the schema** in the prompt:

- 5 content pieces instead of 9
- 1-sentence descriptions (max 25 words) instead of 2-3 sentences
- 2 campaigns instead of 3
- 3 priorities instead of 4

Target output: ~2,500-3,500 completion tokens. Well inside any free-tier cap.

**(b) Add JSON repair in Parse Content** so I never lose a 95%-complete output to a single missing bracket:

```javascript
const tryRepair = (text) => {
  let t = text.trim();
  const openBrace = (t.match(/\{/g) || []).length;
  const closeBrace = (t.match(/\}/g) || []).length;
  const openBracket = (t.match(/\[/g) || []).length;
  const closeBracket = (t.match(/\]/g) || []).length;
  t = t.replace(/,\s*$/, '').replace(/,\s*[^"{[\]0-9ntf][^,{}[\]]*$/, '');
  const openQuotes = (t.match(/(?<!\\)"/g) || []).length;
  if (openQuotes % 2 !== 0) t = t + '"';
  for (let i = 0; i < openBracket - closeBracket; i++) t = t + ']';
  for (let i = 0; i < openBrace - closeBrace; i++) t = t + '}';
  return t;
};

try { content = JSON.parse(raw); }
catch (e) {
  try {
    content = JSON.parse(tryRepair(raw));
    parse_repaired = true;  // flag in output so HTML can show a banner
  } catch (e2) {
    // full fallback
  }
}
```

The repair catches ~90% of truncation cases: close unclosed strings, close unclosed arrays and objects in reverse nesting order. The HTML renders what the model did produce, with a parse-warning banner.

## 5. Self-contradictory recommendations

**Symptom:** An early Decision output said:

- `headline`: "Promote mid-band product X"
- `crowded_band`: "Avoid the mid band — saturated with 7 listings"
- `whitespace`: "Premium band is the gap"

The agent recommended buying in the band it told me to avoid.

**Diagnosis**

The schema enforced shape. It did not enforce logic. A perfectly valid JSON object can contain contradictory fields.

**Fix**

Added CONSISTENCY RULES to the prompt, above the "Return ONLY JSON" line:

```
1. Your headline must propose a product in the band your whitespace identifies,
   not the band your crowded_band names. If those contradict, rewrite until
   they align.

2. Frame recommendations as actions WAYFAIR can take (launch a new SKU, source
   a brand, reprice, bundle, expand sizes) — never "promote this competitor's
   product."

3. Verify the top product you cite actually matches the category. If the
   product name says "area rug" or "outdoor rug" and you're analysing shag,
   note it in cautions and pick a different product.
```

The rules held. Next run's headline targeted the band the whitespace identified, framed the action as "Launch a sub-$70 budget 8x10 shag" (a Wayfair action, not a promotion), and the `cautions` field flagged the Rifle Paper Co. indoor/outdoor product the course API had mis-tagged as a shag.

---

## What generalized

Three debugging patterns that now apply to any LLM agent I build:

1. **Check response metadata before iterating on prompts.** `finish_reason`, `completionTokens`, `text.length`. These three fields separate model-selection problems from prompt-engineering problems. Prompt iteration on a reasoning model produces nothing no matter how well the prompt is written.

2. **Grep the output against the source.** Any claim the LLM makes about data I provided should be a substring of that data. If it's not, the claim is suspect. One shell command gives you ground truth in 30 seconds.

3. **Schema enforces shape, prompt rules enforce logic.** Both are necessary. A valid JSON object can be self-contradictory. Explicit consistency rules in the prompt catch what the schema can't.

These are the patterns a hiring manager should see when evaluating whether I can be trusted with LLM infrastructure.
