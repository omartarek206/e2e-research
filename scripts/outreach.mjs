// The action list: who to contact first, one card per contact, with a ready-to-send message.
// Usage:  node outreach.mjs <project> [--top 10]
// Reads merged.json and the `outreach` export of rules.mjs (all optional, but write `message` for the domain):
//   outreach: {
//     top: 10,                          // how many ready rows to take by score, before pinned rows are added
//     cc: '44',                         // country code for WhatsApp links when numbers are local
//     facts: u => ['350 m²', '45,000 per month'],          // the short facts line per row
//     message: card => '...',            // the message for one card (card.units are the rows, card.phones, card.emails)
//     subject: card => '...',            // email subject, when the card has an email
//     exclude: u => false,               // extra exclusions, e.g. u.team && u.team.unavailable
//     phrases: { open: '...', close: '...' },        // the person's fixed opening and closing, copied character for character;
//                                                    // the build fails if any message does not start and end with them
//     nearMisses: 5,                     // rows that miss exactly one hard limit, listed separately with the limit they miss
//     ask: ['quotes_eur'],               // ready fields that pages rarely state: unknown means "ask", not "fails";
//                                        // a stated value that fails is still a miss, and each card lists what to ask
//     nearMissTolerance: 0.2,            // a numeric limit counts as nearly met within 20% of it (a year: one year off)
//   }
// Writes actions.json (the selection, also read by plan.mjs) and publish/<slug>-actions.html (+ .full.html).
// Reads <project>/decisions.json when present (the file the page's Export decisions button saves) and embeds it.
// Rows: live, pass the page's "ready" preset (the brief's hard limits, never loosened to fill the list), no stated conflict
// with the brief (u.conflicts), not excluded, top N by score; then every live pinned row (team pin). Rows that miss exactly one
// hard limit, or pass them but state a conflict, are listed apart as near misses, each with what it misses.
// Rows that share a phone number or an email become one card with one message. Fails if a number lands on two cards.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.argv[2] || '.');
const argTop = (() => { const i = process.argv.indexOf('--top'); return i > 0 ? +process.argv[i + 1] : null; })();
const rules = (await import(pathToFileURL(path.join(ROOT, 'rules.mjs')).href)).default;
const O = rules.outreach || {};
const { meta, units } = JSON.parse(fs.readFileSync(path.join(ROOT, 'merged.json'), 'utf8'));
const top = argTop || O.top || 10;

const label = k => ((meta.columns || []).find(c => c.field === k) || {}).label || k.replace(/_/g, ' ');
const isYear = k => ((meta.columns || []).find(c => c.field === k) || {}).fmt === 'year' || /year/i.test(k);
const num = (v, k) => typeof v === 'number' && !(k && isYear(k)) ? v.toLocaleString('en-US') : v;
// a near miss is close to the limit it misses: within this share of a numeric limit (rules.outreach.nearMissTolerance)
const TOL = O.nearMissTolerance ?? 0.2;
const close = (v, lim) => typeof v === 'number' && typeof lim === 'number' && Math.abs(v - lim) <= Math.abs(lim) * TOL;
const ASK = new Set(O.ask || []);
const unknown = v => v == null || v === '' || /^(not stated|unknown|n\/a)$/i.test(String(v));
const asksOf = u => [...ASK].filter(k => (meta.ready || {})[k] && unknown(u[k])).map(k => label(k));
const misses = u => Object.entries(meta.ready || {}).flatMap(([k, cond]) => { const v = u[k];
  if (ASK.has(k) && unknown(v)) return [];
  if (Array.isArray(cond)) return cond.includes(v) ? [] : [`${label(k)}: ${v ?? 'not stated'}`];
  if (v == null) return [`${label(k)} not stated`];
  if (cond.min != null && v < cond.min) return [`${label(k)} ${num(v, k)} is below ${num(cond.min, k)}`];
  if (cond.max != null && v > cond.max) return [`${label(k)} ${num(v, k)} is above ${num(cond.max, k)}`];
  return []; });
const conflictsOf = u => (u.conflicts || []).map(x => typeof x === 'string' ? x : `${x.limit || 'conflict'}: "${x.quote || ''}"`);
const live = units.filter(u => u.status !== 'removed' && !(O.exclude && O.exclude(u)));
const picked = live.filter(u => !misses(u).length && !conflictsOf(u).length).sort((a, b) => b.score - a.score).slice(0, top);
for (const u of live) if (u.team && u.team.pin && !picked.includes(u)) picked.push(u);

const emailsOf = u => [...new Set([].concat(u.emails || [], u.email || []).filter(Boolean).map(e => String(e).trim().toLowerCase()))];
const phonesOf = u => [...new Set((u.phones || []).map(p => String(p).replace(/[^\d+]/g, '')).filter(Boolean))];
// union rows that share any contact
const parent = picked.map((_, i) => i); const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
const seen = new Map();
picked.forEach((u, i) => { for (const c of [...phonesOf(u), ...emailsOf(u)]) { if (seen.has(c)) parent[find(i)] = find(seen.get(c)); else seen.set(c, i); } });
const groups = new Map(); picked.forEach((u, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(u); });

const defaultFacts = u => (meta.columns || []).filter(c => c.show !== false && !['rank', 'score', 'copies', 'team', 'status', 'sources', 'lister'].includes(c.field) && u[c.field] != null).slice(0, 4).map(c => `${c.label} ${typeof u[c.field] === 'number' ? u[c.field].toLocaleString('en-US') : u[c.field]}`);
const defaultMessage = card => `TEMPLATE, rewrite in the person's voice and language before sending:\nHello, I am asking about ${card.units.map(u => u.title || u.uid).join('; ')}. Is it still available, and what are the terms?`;
const cards = [...groups.values()].map((us, i) => {
  us.sort((a, b) => b.score - a.score);
  const card = { key: 'k' + us[0].ids[0], phones: [...new Set(us.flatMap(phonesOf))], emails: [...new Set(us.flatMap(emailsOf))], units: us };
  card.message = (O.message || defaultMessage)(card);
  card.subject = card.emails.length ? (O.subject ? O.subject(card) : `Enquiry: ${us[0].title || us[0].uid}`) : null;
  return card;
}).sort((a, b) => b.units[0].score - a.units[0].score);

// checks before writing: no number or email on two cards, no removed row
const owner = new Map();
for (const c of cards) for (const x of [...c.phones, ...c.emails]) { if (owner.has(x) && owner.get(x) !== c.key) throw new Error(`contact ${x} is on two cards`); owner.set(x, c.key); }
if (cards.some(c => c.units.some(u => u.status === 'removed'))) throw new Error('a removed row was selected');

const slim = u => ({ ids: u.ids, misses: [...misses(u), ...conflictsOf(u)], asks: asksOf(u), title: u.title || null, rank: u.rank ?? null, score: u.score, pinned: !!(u.team && u.team.pin), status: u.status, facts: (O.facts || defaultFacts)(u), lister: u.lister || null,
  links: (u.links || []).filter(l => l.status !== 'removed').map(l => ({ source: l.source, url: l.url })), removedCopies: (u.links || []).filter(l => l.status === 'removed').length, team: u.team || null, reply: u.reply || null });
// the person's fixed phrases: copied, never paraphrased
if (O.phrases) for (const c of cards) {
  const m = String(c.message).trim();
  if (O.phrases.open && !m.startsWith(O.phrases.open)) throw new Error(`message for ${c.key} does not start with the fixed opening "${O.phrases.open}"`);
  if (O.phrases.close && !m.endsWith(O.phrases.close)) throw new Error(`message for ${c.key} does not end with the fixed closing "${O.phrases.close}"`);
}
// every row on the list should show, in its own words, that it is the kind of candidate that can do the job
if ((meta.ready || {}).kind) { const unproven = picked.filter(u => !u.kind_quote); if (unproven.length) console.error(`${unproven.length} rows on the list have no kind_quote: open each one's own page and confirm the kind before sending (${unproven.map(u => u.title || u.ids[0]).slice(0, 5).join('; ')})`); }
const nearOne = u => { const m = misses(u), c = conflictsOf(u); if (m.length + c.length !== 1) return false; if (c.length) return true;
  // the one missed limit must be numeric and close (a year one off, a price within the tolerance); a missed category is not near
  return Object.entries(meta.ready || {}).some(([k, cond]) => !Array.isArray(cond) && u[k] != null && ((cond.min != null && u[k] < cond.min && (isYear(k) ? cond.min - u[k] <= 1 : close(u[k], cond.min))) || (cond.max != null && u[k] > cond.max && (isYear(k) ? u[k] - cond.max <= 1 : close(u[k], cond.max))))); };
const nearMisses = live.filter(u => !picked.includes(u) && nearOne(u)).sort((a, b) => b.score - a.score).slice(0, O.nearMisses ?? 5)
  .map(u => ({ ...slim(u), contact: phonesOf(u)[0] || emailsOf(u)[0] || null }));
// decisions exported from the page (Export decisions -> <project>/decisions.json) ride along, so a rebuilt page opened
// anywhere starts from them; the page keeps whichever copy of a decision is newer
let decisions = {}; try { decisions = JSON.parse(fs.readFileSync(path.join(ROOT, 'decisions.json'), 'utf8')) || {}; } catch {}
const out = { built: new Date().toISOString(), title: meta.title, unitNoun: meta.unitNoun, cc: O.cc || '', ready: meta.ready || {}, decisions, nearMisses, cards: cards.map(c => ({ key: c.key, phones: c.phones, emails: c.emails, subject: c.subject, message: c.message, units: c.units.map(slim) })) };
fs.writeFileSync(path.join(ROOT, 'actions.json'), JSON.stringify(out, null, 1));

const tpl = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'actions.html'), 'utf8');
const page = tpl.replace('/*DATA*/null', JSON.stringify(out).replace(/<\/script/gi, '<\\/script'));
const slug = (rules.slug || rules.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-actions';
fs.mkdirSync(path.join(ROOT, 'publish'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'publish', slug + '.html'), page);
fs.writeFileSync(path.join(ROOT, 'publish', slug + '.full.html'), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>\n${page}\n</body></html>`);
console.log(JSON.stringify({ cards: cards.length, rows: picked.length, nearMisses: nearMisses.length, pinned: picked.filter(u => u.team && u.team.pin).length, withoutContact: cards.filter(c => !c.phones.length && !c.emails.length).length, page: `publish/${slug}.html` }));
