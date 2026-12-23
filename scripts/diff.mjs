// What changed between two builds, keyed by listing id (never by rank).
// Usage: node diff.mjs <project> [old merged.json]   (default: the newest file in <project>/history/)
// Prints JSON: entered, left, status and price changes, rank moves, and whether every person-supplied note is still on the same listing.
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(process.argv[2] || '.');
const hist = path.join(ROOT, 'history');
const oldPath = process.argv[3] || (fs.existsSync(hist) ? fs.readdirSync(hist).filter(f => /^merged_.*\.json$/.test(f)).sort().map(f => path.join(hist, f)).pop() : null);
if (!oldPath) { console.error('no previous build: pass its path, or rebuild once so build.mjs keeps one in history/'); process.exit(1); }
const load = f => JSON.parse(fs.readFileSync(f, 'utf8')).units;
const A = load(oldPath), B = load(path.join(ROOT, 'merged.json'));
const idx = us => { const m = new Map(); us.forEach(u => (u.ids || []).forEach(id => m.set(String(id), u))); return m; };
const ia = idx(A), ib = idx(B);
const name = u => u.title || u.uid;
const brief = u => ({ ids: u.ids, title: name(u), rank: u.rank ?? null, score: u.score, status: u.status });
const out = { old: path.relative(ROOT, oldPath), entered: [], left: [], removed: [], changed: [], moved: [], notes: { kept: 0, lost: [] } };
for (const u of B) if (!(u.ids || []).some(id => ia.has(String(id)))) out.entered.push({ ...brief(u), first_seen: u.first_seen });
for (const u of A) if (!(u.ids || []).some(id => ib.has(String(id)))) out.left.push(brief(u));
for (const u of B) {
  const o = (u.ids || []).map(id => ia.get(String(id))).find(Boolean); if (!o) continue;
  if (u.status === 'removed' && o.status !== 'removed') out.removed.push({ ...brief(u), was_rank: o.rank ?? null, change_note: u.change_note || null });
  else if (u.status !== o.status || u.change_note !== o.change_note) out.changed.push({ ...brief(u), was: o.status, change_note: u.change_note || null });
  if (u.status !== 'removed' && o.rank != null && u.rank != null && o.rank !== u.rank) out.moved.push({ title: name(u), from: o.rank, to: u.rank });
  if (o.team) { if (u.team && u.team.note === o.team.note) out.notes.kept++; else out.notes.lost.push({ ids: o.ids, title: name(o), note: o.team.note }); }
}
console.log(JSON.stringify(out, null, 1));
if (out.notes.lost.length) { console.error('NOTES LOST ON', out.notes.lost.length, 'ROWS'); process.exit(2); }
