// Generic merge + score + render engine for e2e-research.
// Usage:  node build.mjs <project-dir>
// The project dir holds: raw/*.json (collected records), rules.mjs (domain rules, see rules.example.mjs),
// optional team.json, contacts.json, status.json, nomerge.json, and gets merged.json + publish/<name>.html.
// Everything domain-specific (how two records are "the same", what scores well, which columns show) lives in rules.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.argv[2] || '.');
const rules = (await import(pathToFileURL(path.join(ROOT, 'rules.mjs')).href)).default;
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { return dflt; } };
const team = readJson('team.json', []);
const contacts = readJson('contacts.json', {});
const status = readJson('status.json', {});
const nomergePairs = readJson('nomerge.json', []);
const NOMERGE = new Set(nomergePairs.flatMap(([a, b]) => [a + '|' + b, b + '|' + a]));

// 1. load. Each raw file is one pass: <source>.json is the first pass, <source>_<YYYY-MM-DD>.json a later one.
// For one listing (source:id), the newest pass wins for every field it states, and older passes only fill the gaps.
// status and change_note always come from the newest pass, so a refresh that marks a listing removed or repriced sticks.
// Inside one pass, a detail-read record beats a card-only one, then the later listed date (no gap filling inside a pass).
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;   // plain code-unit order, the same as Array.sort()
const passOf = f => (f.match(/_(\d{4}-\d{2}-\d{2})\.json$/) || [])[1] || '';
const files = fs.readdirSync(path.join(ROOT, 'raw')).filter(f => f.endsWith('.json'))
  .sort((a, b) => cmp(passOf(a), passOf(b)) || cmp(a, b));
const raw = [];
for (const f of files) {
  try { const arr = JSON.parse(fs.readFileSync(path.join(ROOT, 'raw', f), 'utf8')); if (Array.isArray(arr)) for (const r of arr) raw.push({ ...r, _pass: passOf(f) }); }
  catch (e) { console.error('skip', f, e.message); }
}
const NEWEST_ONLY = new Set(['status', 'change_note']);
const byKey = new Map();
for (const r of raw) {
  const k = `${r.source}:${r.source_id || r.url}`;
  const prev = byKey.get(k);
  if (!prev) { byKey.set(k, { ...r, _first: r._pass }); continue; }
  const later = r._pass > prev._pass;
  const samePassBetter = r._pass === prev._pass && ((r.detail_fetched && !prev.detail_fetched) || (!!r.detail_fetched === !!prev.detail_fetched && (r.listed_date || '') > (prev.listed_date || '')));
  if (r._pass < prev._pass) { for (const [f, v] of Object.entries(r)) if (prev[f] == null && v != null && !NEWEST_ONLY.has(f)) prev[f] = v; continue; }
  if (!later && !samePassBetter) continue;
  const next = { ...r, _first: prev._first };
  if (later) {
    for (const [f, v] of Object.entries(prev)) if (next[f] == null && v != null && !NEWEST_ONLY.has(f)) next[f] = v;
    next.detail_fetched = !!(r.detail_fetched || prev.detail_fetched);
  }
  byKey.set(k, next);
}
const passes = [...new Set(raw.map(r => r._pass))].sort();
let recs = [...byKey.values()].map(r => ({ ...rules.normalize(r), status: (r.status || 'live').trim(), first_seen: r._first || null, last_seen: r._pass || null }));
recs = rules.prepare ? rules.prepare(recs, { contacts }) : recs;
recs.forEach(r => { r._phones = new Set(contacts[String(r.source_id)] || []); });

// 2. union-find merge with group guards
const parent = recs.map((_, i) => i);
const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
const gIds = recs.map(r => new Set([String(r.source_id)]));
const gGuard = recs.map(r => rules.guard(r));      // {sets: {name: Set}, ranges: {name: [lo, hi, tol]}}
const reason = new Map();
const join = (i, j) => {
  const a = find(i), b = find(j); if (a === b) return true;
  for (const x of gIds[a]) for (const y of gIds[b]) if (NOMERGE.has(x + '|' + y)) return false;
  const A = gGuard[a], B = gGuard[b], merged = { sets: {}, ranges: {} };
  for (const k of Object.keys(A.sets)) { const s = new Set([...A.sets[k], ...B.sets[k]]); if (s.size > 1) return false; merged.sets[k] = s; }
  for (const k of Object.keys(A.ranges)) {
    const ra = A.ranges[k], rb = B.ranges[k];
    if (ra && rb) { const lo = Math.min(ra[0], rb[0]), hi = Math.max(ra[1], rb[1]); if ((hi - lo) / hi > ra[2]) return false; merged.ranges[k] = [lo, hi, ra[2]]; }
    else merged.ranges[k] = ra || rb;
  }
  parent[b] = a; for (const x of gIds[b]) gIds[a].add(x); gGuard[a] = merged; return true;
};
// R1 shared ids across sites that share them
const byId = new Map();
recs.forEach((r, i) => { const k = rules.idKey(r); if (byId.has(k)) { if (join(byId.get(k), i)) reason.set(i, 'same listing id'); } else byId.set(k, i); });
// R2+ pairwise within partitions: a shared contact number, else the project's own rule
const parts = new Map();
recs.forEach((r, i) => { const k = rules.partition(r); if (k == null) return; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(i); });
for (const idx of parts.values()) for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
  const a = recs[idx[x]], b = recs[idx[y]];
  if (a.source === b.source && a.source_id === b.source_id) continue;
  let why = null;
  if ([...a._phones].some(p => b._phones.has(p))) why = 'same phone number';
  else why = rules.same(a, b);
  if (why && join(idx[x], idx[y])) reason.set(idx[y], why);
}
const gm = new Map();
recs.forEach((r, i) => { const k = find(i); if (!gm.has(k)) gm.set(k, []); gm.get(k).push(r); r._why = reason.get(i); });

// 3. one unit per group, overrides, score
const idHit = (r, m) => String(r.source_id) === m || new RegExp('(^|[^0-9])' + m + '([^0-9]|$)').test(r.url || '');
const units = [...gm.values()].map((g, i) => {
  const sorted = [...g].sort((a, b) => (b.detail_fetched ? 1 : 0) - (a.detail_fetched ? 1 : 0) || Object.values(b).filter(v => v != null).length - Object.values(a).filter(v => v != null).length);
  const p = { ...sorted[0] };
  for (const o of sorted.slice(1)) for (const [k, v] of Object.entries(o)) if (p[k] == null && v != null) p[k] = v;
  p.links = g.map(r => ({ source: r.source, url: r.url, status: r.status }));
  p.sources = [...new Set(g.map(r => r.source))];
  p.copies = g.length;
  p.status = g.every(r => r.status === 'removed') ? 'removed' : g.some(r => r.status === 'price_changed') ? 'price_changed' : g.some(r => r.status === 'updated') ? 'updated' : 'live';
  p.change_note = [...new Set(g.map(r => r.change_note).filter(Boolean))].join('; ') || null;
  p.merge_note = g.length > 1 ? `${g.length} copies merged (${[...new Set(g.map(r => r._why).filter(Boolean))].join('; ')})` : null;
  p.phones = [...new Set(g.flatMap(r => [...r._phones]))];
  p.ids = [...new Set(g.map(r => String(r.source_id)))];
  // fields the project watches (rules.watch, e.g. ['kind']): when copies disagree, say so on the row and treat it as a conflict
  for (const f of rules.watch || []) { const vals = [...new Set(g.map(r => r[f]).filter(v => v != null && v !== '' && !/^not stated$/i.test(String(v))))];
    if (vals.length > 1) { p.disagree = { ...(p.disagree || {}), [f]: vals }; p.conflicts = [...(p.conflicts || []), { limit: f, quote: `sources disagree: ${vals.join(' vs ')}` }]; } }
  p.first_seen = g.map(r => r.first_seen || '').sort()[0] || null;
  p.last_seen = g.map(r => r.last_seen || '').sort().slice(-1)[0] || null;
  const t = team.find(t => g.some(r => (t.match || []).some(m => idHit(r, m))));
  if (t) { p.team = { label: t.label, note: t.note, score: t.score, pin: !!t.pin }; for (const k of rules.overridable || []) if (t[k] != null) p[k] = t[k]; }
  p.reply = p.ids.map(id => status[id]).find(Boolean) || null;
  if (rules.finish) rules.finish(p, g);
  const { factors, weights } = rules.score(p);
  const tot = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  p.factors = factors;
  p.score = p.status === 'removed' ? 0 : Math.round(100 * Object.entries(weights).reduce((a, [k, w]) => a + w * (factors[k] ?? 0), 0) / tot);
  p.uid = 'u' + i;
  for (const k of Object.keys(p)) if (k.startsWith('_')) delete p[k];
  return p;
});
units.sort((a, b) => b.score - a.score);
units.filter(u => u.status !== 'removed').forEach((u, i) => u.rank = i + 1);

// 4. write merged.json and the page
const meta = {
  name: rules.name, title: rules.title || rules.name, built: new Date().toISOString(),
  raw: byKey.size, records: raw.length, passes: passes.map(p => p || 'first'), latestPass: passes.slice(-1)[0] || null,
  units: units.length, removed: units.filter(u => u.status === 'removed').length,
  bySource: Object.fromEntries([...new Set(recs.map(r => r.source))].map(s => [s, recs.filter(r => r.source === s).length])),
  columns: rules.columns, detail: rules.detail, ready: rules.ready, lede: rules.lede || '', how: rules.how || '', unitNoun: rules.unitNoun || 'units',
  mergeHow: rules.mergeHow || 'Copies of one entry are merged into one row when they share a listing id or a contact number, or when the matching rule for this search says they are the same; a merge never joins two entries the person marked as different. Open a row to see every copy and why it was merged. Labels are read from listing text by keyword rules, so check the listing before acting.',
};
// keep the previous build so a refresh can report what changed (scripts/diff.mjs)
const prevPath = path.join(ROOT, 'merged.json');
if (fs.existsSync(prevPath)) {
  try {
    const old = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
    const stamp = String(old.meta && old.meta.built || '').slice(0, 10) || 'unknown';
    const dest = path.join(ROOT, 'history', `merged_${stamp}.json`);
    if (stamp !== meta.built.slice(0, 10) && !fs.existsSync(dest)) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(prevPath, dest); console.error('previous build kept as', path.relative(ROOT, dest)); }
  } catch (e) { console.error('could not keep previous build:', e.message); }
}
fs.writeFileSync(path.join(ROOT, 'merged.json'), JSON.stringify({ meta, units }, null, 1));
const slimKeys = new Set([...rules.columns.map(c => c.field), ...(rules.detail || []).flatMap(d => d.fields), 'uid', 'rank', 'score', 'status', 'change_note', 'links', 'sources', 'copies', 'phones', 'team', 'factors', 'merge_note', 'title', 'notes', 'listed_date', 'lister', 'owner_direct', 'reply', 'first_seen', 'last_seen', 'conflicts', 'emails', 'email', 'disagree']);
const lean = units.map(u => Object.fromEntries(Object.entries(u).filter(([k, v]) => slimKeys.has(k) && v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))));
// page template: the project's own (rules.template, relative to the project) or the skill's default beside this script
const tplPath = rules.template ? path.join(ROOT, rules.template) : path.join(path.dirname(new URL(import.meta.url).pathname), 'page.html');
const tpl = fs.readFileSync(tplPath, 'utf8');
const page = tpl.replace('/*DATA*/null', JSON.stringify({ meta, units: lean }).replace(/<\/script/gi, '<\\/script'));
fs.mkdirSync(path.join(ROOT, 'publish'), { recursive: true });
const slug = (rules.slug || rules.name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
fs.writeFileSync(path.join(ROOT, 'publish', slug + '.html'), page);   // fragment for hosts that add the page skeleton; .full.html below opens on its own
fs.writeFileSync(path.join(ROOT, 'publish', slug + '.full.html'), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>\n${page}\n</body></html>`);
// the research page alone answers half the question: who to contact and what happens next come from these two
if (!fs.existsSync(path.join(ROOT, 'actions.json'))) console.error('no action list yet: add `outreach` to rules.mjs and run outreach.mjs');
else if (fs.statSync(path.join(ROOT, 'actions.json')).mtimeMs < fs.statSync(path.join(ROOT, 'merged.json')).mtimeMs) console.error('the action list is older than this build: run outreach.mjs again');
if (!fs.existsSync(path.join(ROOT, 'plan.json'))) console.error('no plan yet: write plan.json and run plan.mjs');
console.log(JSON.stringify({ ...meta, columns: undefined, detail: undefined, ready: undefined, how: undefined, lede: undefined, mergeHow: undefined }));
