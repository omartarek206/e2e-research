# Merging copies and scoring fit

## Why merging is the hard part

In a market with many intermediaries the same candidate appears 2 to 30 times: several agents list it, each on several sites, at several prices, with different photos and slightly different sizes. The office search had 7,500 listings for about 3,500 real units. A page that shows every copy is unusable; one that merges too eagerly hides real options. The rules below are what survived.

## The engine (`scripts/build.mjs`)

Generic, driven by a per-project `rules.mjs`:

1. **Load** every `raw/*.json`, keep one record per `source:source_id` (prefer the one with `detail_fetched: true`), normalize numbers and categorical values (`rules.normalize`).
2. **Pre-merge fixes** (`rules.prepare`): boilerplate downgrade, area inference from free text, anything that should happen before comparison.
3. **Union-find merge** with reasons. Candidate pairs come from `rules.partition` (compare only within a partition, for example area family or product category) plus the explicit id and contact-number rules. `rules.same(a, b)` returns a reason string or null. `join` refuses a union that would break a guard: each group carries its numbered sub-area set, floor family set, size range and price range, and a merge that would put two different sub-areas, two floor families, sizes more than 5% apart or prices more than 40% apart into one group is rejected even when the pair rule fired. Pairs listed in `nomerge.json` never merge.
4. **Overrides**: notes by id (`team.json`), contacts by id (`contacts.json`), replies by id (`status.json`). An override's `office_use` (or any field named in `rules.overridable`) replaces the heuristic label, and `pin: true` keeps the row on the action list.
5. **Score** via `rules.score(unit)` returning `{factors: {k: 0..1}, weights: {k: n}}`; the engine computes the 0 to 100 score and stores the breakdown.
6. **Render** `merged.json` and the page (`scripts/page.html`) with `rules.columns` deciding what the table shows.

## Rules that earned their place

**R1, same listing id.** Sites that cross-post share ids (two listings sites owned by one company, for example). Treat `ab:<id>` as one key.

**R2, same contact number.** Two listings reached at the same phone number are the same unit or the same lister; with size within tolerance it is the same unit.

**R3, same partition + close size + shared price + lister or wording.** Size within 3%; a shared price among any of (headline, home rate, office rate); then either the same lister (first 12 letters, lowercased, punctuation stripped) or a title word overlap (Jaccard over normalized Arabic and English tokens) above 0.55. In numbered sub-areas (North 3, South 8) the bar is lower (same type, or same lister, or overlap 0.35) because the partition already does most of the work.

**R4, same lister re-posted at another price.** Same lister, close size, title overlap above 0.75, different price. Common when an ad is bumped weekly.

**Guards (the part that matters).** Without them R3 chained: A matches B, B matches C, and after a thousand rows one group holds 24 copies at 38k, 60k and 65k with three floors. The group-level sets (sub-areas, floor families, size range, price range) stop the chain while still letting legitimate 10-copy groups form. The id pass goes through the same `join` so that an id-merged pair also carries its guard sets.

**Floor family when floor is unknown.** `fam()` returns `any` for a missing floor; `any` must not match everything. Fall back to type agreement (duplex/villa vs apartment/office vs basement) when either side has no floor.

**Boilerplate downgrade.** Agencies paste a sign-off into every ad ("we have administrative, medical, residential and commercial units"). A label derived from it is noise. Regex the quote for sign-off phrases; if the title carries no genuine office word, set the label to "not stated" and append a note. Print the count: 44 the first time, 82 after the next refresh, both plausible; 800 would mean the regex over-fired.

**nomerge.json.** `[["idA", "idB", "note why"], ...]`. The person's first-hand knowledge (they visited one and not the other) beats any rule. Keep the note so a later pass does not re-litigate it.

## Scoring

Score each row out of 100 with factors named after what the person cares about, each 0 to 1, each weighted. The office set: office use 20, price 20, size 10, layout 15, entrance and garden 10, parking 5, condition and listing quality 10, team feedback 10. For suppliers it might be: fit to spec 25, price 20, lead time 15, references 15, location 10, responsiveness 15. The constants matter less than two habits:

- **Team feedback is a factor** at 0.5 when there is no feedback, so the person's "looks cool" or "dropped" moves the row without hiding the rest of the score.
- **The breakdown is kept on the row** and shown in the detail panel, so a surprising rank can be argued with.

Price scoring uses the rate the person would actually pay (the office rate where stated), with steps rather than a line: full marks at or under the comfortable figure, 80% at the target, 55% at the ceiling minus a notch, 30% at the ceiling, near zero above.

Condition and listing quality rewards finishing level, stated connectivity, enough photos, a detail page read, owner-direct; penalizes archive photos, contradictions, stale posting dates.

## What the person owns (files keyed by source id)

| File | Holds | Who writes it |
|---|---|---|
| `team.json` | `[{match: [ids], label, note, score 0..1, pin?, <field overrides>}]` | the agent, from what the person says |
| `contacts.json` | `{id: [numbers]}` | the agent, from revealed buttons or the person |
| `status.json` | `{id: {state, date, label, note, followup: [lines]}}` seeds the first stage of a decision | the agent, from replies the person forwards |
| `nomerge.json` | pairs that are different things | the agent, when the person corrects a merge |
| the page's saved decisions (shared store, or `decisions.json`) | the stage, unavailable flag and comment the person sets on the action page | the person, on the page; the agent reads it (or its export, `decisions.json`) |

Never key any of these by rank.

## Quality checks before publishing

- Count of multi-copy groups and the largest group; eyeball the ten largest.
- Spot-check that every row carrying a team label still points at the right listing ids.
- Office-ready (or the domain's "ready") count before and after; a jump of more than about 10% deserves a look at the rule that caused it.
- No shortlisted row has `status: removed`; no contact number appears on two separate rows.
