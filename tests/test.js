// Local tests for competitor-monitoring-agent.json (Aggregate + Snapshot node: price summary per retailer)
// Run: node competitor-monitoring-agent.test.js
// Pure code: no AI, no network, never touches n8n.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const wf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflow.json'), 'utf8'));
const node = (name) => wf.nodes.find((n) => n.name === name);
let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`PASS  ${label}`); }
  catch (e) { failures++; console.log(`FAIL  ${label}\n      ${e.message}`); }
};

// ---------- mock n8n runtime ----------
const run = (nodeName, { input, upstream = {}, staticData = {} }) => {
  const inputItems = input.map((json) => ({ json }));
  const $input = { first: () => inputItems[0], all: () => inputItems };
  const $ = (n) => {
    if (!(n in upstream)) throw new Error(`Node '${n}' hasn't been executed`);
    return { first: () => ({ json: upstream[n] }) };
  };
  const $getWorkflowStaticData = () => staticData;
  const fn = new Function('$', '$input', '$getWorkflowStaticData', node(nodeName).parameters.jsCode);
  return fn($, $input, $getWorkflowStaticData)[0].json;
};

const products = (prices) => prices.map((price, i) => ({ url: `https://example.test/${i}`, name: `p${i}`, price, rating: 4.5, review_count: 10 }));
const aggregate = ({ w = [], a = [], m = [], category = 'Area Rug' }) =>
  run('Aggregate + Snapshot', {
    input: [{ wayfair_products: products(w) }, { amazon_products: products(a) }, { walmart_products: products(m) }],
    upstream: { 'Input Parser': { categoryKey: category.toLowerCase().replace(/\s+/g, '_'), categoryDisplayName: category, focus: '', is_scheduled: false } },
  });

// Prices from the 2026-11-03 area rug report (whole dollars, as shown there)
const WAYFAIR = [74, 72, 80, 101, 160, 423, 40, 441, 247, 118];
const AMAZON = [60, 64, 45, 13, 40, 90, 80, 62, 33, 28];
const WALMART = [27, 35, 12, 12, 13, 13, 30, 55, 40, 37];

check('even count: median is the average of the two middle prices (real report prices)', () => {
  const s = aggregate({ w: WAYFAIR, a: AMAZON, m: WALMART }).summary;
  assert.strictEqual(s.wayfair.median_price, 109.5);
  assert.strictEqual(s.amazon.median_price, 52.5);
  assert.strictEqual(s.walmart.median_price, 28.5);
});

check('two prices: median is their average', () => {
  assert.strictEqual(aggregate({ w: [10, 20] }).summary.wayfair.median_price, 15);
});

check('odd count: median is the middle price', () => {
  assert.strictEqual(aggregate({ w: [5, 1, 9, 3, 7] }).summary.wayfair.median_price, 5);
});

check('one price: median is that price', () => {
  assert.strictEqual(aggregate({ w: [42] }).summary.wayfair.median_price, 42);
});

check('no products: median is null, not a number', () => {
  const s = aggregate({}).summary;
  assert.strictEqual(s.wayfair.median_price, null);
  assert.strictEqual(s.wayfair.min_price, null);
});

check('input order does not change the median', () => {
  const a = aggregate({ w: [1, 2, 3, 100] }).summary.wayfair.median_price;
  const b = aggregate({ w: [100, 3, 2, 1] }).summary.wayfair.median_price;
  assert.strictEqual(a, 2.5);
  assert.strictEqual(a, b);
});

check('products without a price are left out of the median but still counted', () => {
  const s = aggregate({ w: [10, null, 30, undefined] }).summary.wayfair;
  assert.strictEqual(s.median_price, 20);
  assert.strictEqual(s.count, 4);
  assert.strictEqual(s.bands.unknown, 2);
});

check('other summary fields are unchanged (min, max, bands, count)', () => {
  const w = aggregate({ w: WAYFAIR }).summary.wayfair;
  assert.strictEqual(w.min_price, 40);
  assert.strictEqual(w.max_price, 441);
  assert.strictEqual(w.count, 10);
  assert.deepStrictEqual(w.bands, { budget: 4, mid: 4, premium: 2, unknown: 0 });
});

check('the old upper-middle formula is gone from the node code', () => {
  assert.ok(!node('Aggregate + Snapshot').parameters.jsCode.includes('prices[Math.floor(prices.length/2)]'));
});

// ---------- HTML Assembler: the data block for the dashboard builder ----------
const runFull = (nodeName, { input, upstream = {} }) => {
  const inputItems = input.map((json) => ({ json }));
  const $input = { first: () => inputItems[0], all: () => inputItems };
  const $ = (n) => ({ first: () => ({ json: upstream[n] }) });
  return new Function('$', '$input', node(nodeName).parameters.jsCode)($, $input)[0];
};
const BLOCK = /<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/g;
const DECISION = { headline: 'Launch a washable rug', rationale: ['one', 'two'], cautions: 'Sample n=30', whitespace: 'Mid-premium', crowded_band: 'Budget', buyer_intent: 'Act on 7x8' };
const TRENDS = { available: true, rising: [{ query: 'hotel booking', change: '+700%', score: 700 }, { query: '7x8 area rug', change: '+400%', score: 400 }], top: [{ query: 'washable area rug', score: 78 }], count: 3 };
const assemble = ({ w = WAYFAIR, a = AMAZON, m = WALMART, output = JSON.stringify(DECISION), first = true, trends = TRENDS, names = {}, category = 'Area Rug' } = {}) => {
  const agg = aggregate({ w, a, m, category });
  for (const [k, list] of Object.entries(agg.products)) list.forEach((p, i) => { if (names[k] && names[k][i]) p.name = names[k][i]; });
  const data = { ...agg, trends, is_first_run: first, prev_taken_at: first ? null : '2026-10-27T10:00:00.000Z', diff: first ? null : { new: [{ retailer: 'wayfair', name: 'New rug', url: 'https://example.test/n', price: 99 }], gone: [], price_moved: [], rating_moved: [] } };
  const item = runFull('HTML Assembler', { input: [{ output }], upstream: { 'Diff vs Last Run': data } });
  const html = Buffer.from(item.binary.report.data, 'base64').toString('utf8');
  return { html, item, blocks: [...html.matchAll(BLOCK)] };
};

check('Assembler: the page carries exactly one data block and it parses', () => {
  const { html, blocks } = assemble();
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual((html.match(/<script/g) || []).length, 1);
  const r = JSON.parse(blocks[0][1]);
  assert.strictEqual(r.schema, 'retail-report-data');
  assert.strictEqual(r.report_type, 'competitor');
  assert.strictEqual(r.category, 'Area Rug');
  assert.strictEqual(r.status, 'complete');
  assert.deepStrictEqual(r.data.totals, { wayfair: 10, amazon: 10, walmart: 10, all: 30 });
  assert.ok(html.includes('Competitor Monitor · Area Rug'), 'the visible page is still there');
});

check('Assembler: medians and means per retailer are in the block (the fixed median, plus the mean the template needs)', () => {
  const r = JSON.parse(assemble().blocks[0][1]);
  assert.strictEqual(r.data.retailers.wayfair.median_price, 109.5);
  assert.strictEqual(r.data.retailers.wayfair.mean_price, 175.6);
  assert.strictEqual(r.data.retailers.amazon.median_price, 52.5);
  assert.strictEqual(r.data.retailers.amazon.mean_price, 51.5);
  assert.strictEqual(r.data.retailers.walmart.mean_price, 27.4);
  assert.deepStrictEqual(r.data.retailers.wayfair.bands, { budget: 4, mid: 4, premium: 2, unknown: 0 });
  assert.strictEqual(r.data.retailers.wayfair.label, 'Wayfair');
});

check('Assembler: Google Trends queries that are not about the category are flagged on_topic false, and the rule is stated', () => {
  const r = JSON.parse(assemble().blocks[0][1]);
  const byQuery = Object.fromEntries([...r.data.trends.rising, ...r.data.trends.top].map((q) => [q.query, q.on_topic]));
  assert.strictEqual(byQuery['hotel booking'], false);
  assert.strictEqual(byQuery['7x8 area rug'], true);
  assert.strictEqual(byQuery['washable area rug'], true);
  assert.strictEqual(r.data.trends.on_topic_rule, 'query contains "rug"');
  assert.ok(r.warnings.some((w) => /1 Google Trends queries are not about/.test(w)));
});

check('Assembler: a multi-word category keeps related searches: any distinctive word of the name counts, generic words like "area" and "outdoor" do not', () => {
  const trends = { available: true, rising: ['hallway rug', 'runner rugs', 'hotel booking', 'hallway cleaning tips'].map((query) => ({ query, change: '+10%', score: 10 })), top: [], count: 4 };
  const r = JSON.parse(assemble({ category: 'Hallway Runner', trends }).blocks[0][1]);
  assert.deepStrictEqual(r.data.trends.rising.map((q) => q.on_topic), [true, true, false, true]);
  assert.strictEqual(r.data.trends.on_topic_rule, 'query contains "hallway" or "runner"');
  const outdoor = JSON.parse(assemble({ category: 'Outdoor Rug', trends: { available: true, rising: [{ query: 'patio rugs' }, { query: 'outdoor furniture' }], top: [], count: 2 } }).blocks[0][1]);
  assert.deepStrictEqual(outdoor.data.trends.rising.map((q) => q.on_topic), [true, false]);
  assert.strictEqual(outdoor.data.trends.on_topic_rule, 'query contains "rug"');
});

check('Assembler: the AI decision is labelled model_written; if it cannot be read the status is incomplete and the decision is null', () => {
  const ok = JSON.parse(assemble().blocks[0][1]);
  assert.strictEqual(ok.data.decision.provenance, 'model_written');
  assert.strictEqual(ok.data.decision.headline, 'Launch a washable rug');
  const bad = JSON.parse(assemble({ output: 'this is not json' }).blocks[0][1]);
  assert.strictEqual(bad.status, 'incomplete');
  assert.deepStrictEqual(bad.failed_sections, ['decision']);
  assert.strictEqual(bad.data.decision, null);
  assert.ok(bad.warnings.some((w) => /decision could not be read/.test(w)));
});

check('Assembler: unavailable data is listed, and few products or low confidence give warnings', () => {
  const r = JSON.parse(assemble({ w: [50, 60], a: [20], m: [] }).blocks[0][1]);
  assert.deepStrictEqual(r.unavailable, ['suppliers', 'discount_tiers', 'attribute_comparison']);
  assert.ok(r.warnings.some((w) => /Wayfair: only 2 products/.test(w)));
  assert.ok(r.warnings.some((w) => /Low confidence/.test(w)));
  assert.strictEqual(r.data.retailers.walmart.median_price, null);
  assert.strictEqual(r.data.retailers.walmart.mean_price, null);
});

check('Assembler: the diff is null on a first run and carried on later runs', () => {
  assert.strictEqual(JSON.parse(assemble({ first: true }).blocks[0][1]).data.diff, null);
  const later = JSON.parse(assemble({ first: false }).blocks[0][1]).data.diff;
  assert.strictEqual(later.prev_taken_at, '2026-10-27T10:00:00.000Z');
  assert.strictEqual(later.new[0].name, 'New rug');
});

check('Assembler: a product name with a closing script tag cannot break out of the block or the page', () => {
  const evil = '</script><img src=x onerror=alert(1)>';
  const { html, blocks } = assemble({ names: { wayfair: [evil] } });
  assert.strictEqual(blocks.length, 1);
  assert.ok(!blocks[0][1].includes('<'));
  assert.strictEqual((html.match(/<script/g) || []).length, 1);
  assert.ok(!/<img src=x/.test(html), 'the visible page escapes it too');
  const names = Object.values(JSON.parse(blocks[0][1]).data.products).flat().map((p) => p.name);
  assert.ok(names.includes(evil), 'the block keeps the text exactly');
});

console.log(failures ? `\n${failures} check(s) failed` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
