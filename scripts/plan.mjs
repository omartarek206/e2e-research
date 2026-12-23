// The plan: what happens each day until the target, built from the project's plan.json and the action list's selection
// (actions.json, from outreach.mjs), so the plan and the action list never disagree.
// Usage:  node plan.mjs <project>
// plan.json (every section optional except title, target and days):
// {
//   "title": "Supplier by 21 Dec", "target": "2026-12-21", "lede": "one sentence",
//   "decisions": [{ "who": "Sam", "what": "approve the RFQ", "recommend": "send Monday" }],
//   "days": [{ "date": "2026-12-08", "what": "send RFQs to the first 6", "who": "Sam", "done": "6 sent", "gate": false }],
//   "money": [{ "item": "sample order", "low": "EUR 400", "high": "EUR 900", "note": "" }],
//   "offer": ["what goes in the offer or order"],
//   "scorecard": { "must": ["..."], "checks": ["..."], "scores": ["..."] },
//   "risks": [{ "if": "no reply by Thursday", "then": "send wave 2" }],
//   "update": "a paste-ready update for the team channel"
// }
// Dates live in plan.json, never in prose: when the target slips, change the dates and say so in the lede.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.argv[2] || '.');
const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'plan.json'), 'utf8'));
const A = fs.existsSync(path.join(ROOT, 'actions.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'actions.json'), 'utf8')) : null;
const rules = (await import(pathToFileURL(path.join(ROOT, 'rules.mjs')).href)).default;
if (!P.title || !P.target || !Array.isArray(P.days)) throw new Error('plan.json needs title, target and days');
const today = (process.env.PLAN_TODAY || new Date().toISOString()).slice(0, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const style = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'actions.html'), 'utf8').match(/<style>[\s\S]*?<\/style>/)[0]
  .replace('</style>', `table { border-collapse: collapse; width: 100%; font-size: 13.5px; } th, td { text-align: left; vertical-align: top; padding: 8px 10px; border-bottom: 1px solid var(--line); }
th { font-family: var(--f-mono); font-size: 11px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-muted); background: var(--paper-sunken); }
.tablewrap { overflow-x: auto; border: 1px solid var(--line); } tr.past td { color: var(--ink-faint); } tr.today td { background: var(--accent-tint); }
.tag { font-family: var(--f-mono); font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase; padding: 2px 6px; border: 1px solid var(--ink); }
.warn { border: 1px dashed var(--ink); padding: 10px 12px; color: var(--ink); } h2 { font-family: var(--f-display); text-transform: uppercase; color: var(--ink); font-size: 18px; margin: 10px 0 0; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); } .cols > div { background: var(--paper); padding: 12px; }
ul.plain { margin: 6px 0 0; padding-left: 18px; }
</style>`);
const days = [...P.days].sort((a, b) => a.date.localeCompare(b.date));
const slipped = P.target < today;
const rows = A ? A.cards.flatMap(c => c.units.map(u => ({ ...u, contact: c.phones[0] || c.emails[0] || '' }))) : [];
const words = P.title.split(' ');
const sec = (h, body) => body ? `<h2>${esc(h)}</h2>${body}` : '';
const table = (head, trs) => `<div class="tablewrap"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${trs.join('')}</tbody></table></div>`;
const html = `<title>${esc(P.title)}</title>
${style}
<main>
<span class="label">P.01 · Plan · built ${esc(day(today))}</span>
<h1>${esc(words.slice(0, -1).join(' '))} <span class="turn">${esc(words.slice(-1)[0])}</span></h1>
${P.lede ? `<p class="lede">${esc(P.lede)}</p>` : ''}
${slipped ? `<p class="warn">The target date (${esc(day(P.target))}) has passed. Reset the dates in plan.json and say in the lede that it slipped.</p>` : ''}
<ul class="stats"><li><span class="label">P.02 · Target</span><b>${esc(day(P.target))}</b></li><li><span class="label">P.03 · Days left</span><b>${Math.max(0, Math.round((Date.parse(P.target) - Date.parse(today)) / 864e5))}</b></li><li><span class="label">P.04 · Gates</span><b>${days.filter(d => d.gate).length}</b></li>${A ? `<li><span class="label">P.05 · On the shortlist</span><b>${rows.length}</b></li>` : ''}</ul>
${sec('Decisions still owed', P.decisions && P.decisions.length ? table(['Who', 'Decision', 'Recommendation'], P.decisions.map(d => `<tr><td>${esc(d.who)}</td><td>${esc(d.what)}</td><td>${esc(d.recommend)}</td></tr>`)) : '')}
${sec('Day by day', table(['Day', 'What happens', 'Who', 'Done when'], days.map(d => `<tr class="${d.date < today ? 'past' : d.date === today ? 'today' : ''}"><td>${esc(day(d.date))}</td><td>${d.gate ? '<span class="tag">Gate</span> ' : ''}${esc(d.what)}</td><td>${esc(d.who)}</td><td>${esc(d.done)}</td></tr>`)))}
${sec('Shortlist', rows.length ? table(['#', (A.unitNoun || 'Row').replace(/s$/, ''), 'Fit', 'Status', 'Contact'], rows.map(u => `<tr><td>${u.pinned ? 'PIN' : esc(u.rank)}</td><td>${u.links[0] ? `<a href="${esc(u.links[0].url)}" target="_blank" rel="noopener">${esc(u.title || u.ids[0])}</a>` : esc(u.title || u.ids[0])}<div class="sub">${esc(u.facts.join(' · '))}</div></td><td>${u.score}</td><td>${esc(u.status)}</td><td>${esc(u.contact)}</td></tr>`)) : '<p class="note">Run outreach.mjs first so the plan uses the same shortlist as the action list.</p>')}
${P.scorecard ? sec('Scorecard', `<div class="cols">${[['Must-haves (fail the row)', P.scorecard.must], ['Checks', P.scorecard.checks], ['Score 1 to 5', P.scorecard.scores]].map(([h, l]) => `<div><span class="label">${esc(h)}</span><ul class="plain">${(l || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>`) : ''}
${sec('Money to have ready', P.money && P.money.length ? table(['Item', 'Low', 'High', 'Note'], P.money.map(m => `<tr><td>${esc(m.item)}</td><td>${esc(m.low)}</td><td>${esc(m.high)}</td><td>${esc(m.note)}</td></tr>`)) : '')}
${sec('What goes in the offer', P.offer && P.offer.length ? `<ul class="plain">${P.offer.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '')}
${sec('Update for the team', P.update ? `<pre class="msg" dir="auto" id="upd">${esc(P.update)}</pre><div><button class="btn" onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById('upd').textContent).then(()=>{this.textContent='Copied'}).catch(()=>{})">Copy update</button></div>` : '')}
${sec('If something goes wrong', P.risks && P.risks.length ? table(['If', 'Then'], P.risks.map(r => `<tr><td>${esc(r.if)}</td><td>${esc(r.then)}</td></tr>`)) : '')}
</main>`;
const slug = (rules.slug || rules.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-plan';
fs.mkdirSync(path.join(ROOT, 'publish'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'publish', slug + '.html'), html);
fs.writeFileSync(path.join(ROOT, 'publish', slug + '.full.html'), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>\n${html}\n</body></html>`);
console.log(JSON.stringify({ page: `publish/${slug}.html`, days: days.length, gates: days.filter(d => d.gate).length, shortlist: rows.length, slipped }));
