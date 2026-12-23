---
name: e2e-research
description: Run a thorough, repeatable search across many websites, marketplaces, feeds or documents and turn the results into one merged, ranked, filterable research page plus an action list and a dated plan. Use this whenever someone wants to find, compare or shortlist candidates of any kind (a place to rent or buy, suppliers, contractors, used cars, jobs, grants, tools, courses, venues, hires) from more than one source, wants "all the listings", "everything out there", a comparison table, a ranked shortlist, or asks to refresh or re-check an earlier search. Also use it when a search already exists and they want new entries added, duplicates merged, removed entries flagged, or their own decisions tracked per candidate. Not for a single quick lookup that one page answers.
license: MIT
compatibility: Needs a shell, Node.js 18 or later and network access. Sub-agents, a browser tool, page hosting and web search are optional; SKILL.md gives the fallback for each.
---

# E2E research

A method for the kind of search where the answer is "all of them, deduplicated, ranked, and kept up to date": gather candidates from every source worth checking, put them in one schema, merge the copies, score them against what the person actually wants, publish a page they can filter, and keep the pages current as they act on the results.

It came out of an office search across 11 listing sites (7,500 listings, 3,500 units after merging) and is written so the same steps work for suppliers, cars, jobs, venues or anything else with many candidates spread over many sources. Nothing below is specific to property; where an example is, it is marked as one.

## What it needs from the agent running it

Required: a shell, Node.js 18 or later (the scripts use only Node's standard library), and file read and write. Everything else is optional, and each optional part has a fallback:

| If your agent has | Use it for | Without it |
|---|---|---|
| Parallel sub-agents | One collector per source, all at once (phase 3) | Collect one source at a time; same files, same schema, slower |
| A browser tool | Sites whose rules allow automated access but whose pages need JavaScript or a sign-in | Those sites go on the person's manual-check list |
| A way to host pages with a shared store | Publishing the pages to a link, with decisions shared by everyone who opens it | Open the `.full.html` files locally or put them on any static host; decisions are saved in the browser and exported to `decisions.json` in the project |
| A web search tool | Finding sources during the inventory | Ask the person for the source list, and use directories and sitemaps |

Before the first fetch of a project, tell `fetch.mjs` which AI provider is doing the fetching, so the robots.txt sections addressed to that provider's crawlers apply: `node <skill>/scripts/fetch.mjs <project> agents <preset>` (`agents --list` shows the presets and aliases such as `claude`, `codex` and `gemini`; an unknown word is refused, and `--name <name>` adds a robots.txt name the provider publishes). Until it is set, a page must be allowed by every known AI crawler name and by the `*` section, the strictest reading; a provider with no preset stays unset. Never set a provider other than the one running.

## The shape of the work

| Phase | Output | Read |
|---|---|---|
| 1. Frame | A short brief: goal, must-haves, nice-to-haves, hard limits, areas or categories, what "ready" means | this file |
| 2. Inventory sources | A list of every source, how each is reached, and its access rules | `references/collection.md` |
| 3. Collect | One JSON file per source in a shared schema, written incrementally (by parallel agents where the tool has them) | `references/collection.md`, `assets/SCHEMA.template.md` |
| 4. Merge and score | `merged.json`: one row per real candidate, with copies, reasons, a fit score and the person's own notes | `references/merging-and-scoring.md`, `scripts/build.mjs` |
| 5. Publish | A research page (table on desktop, cards on phone, a filter on every column), an action list for the top N, a dated plan, a handoff note | `references/reports.md`, `scripts/outreach.mjs`, `scripts/plan.mjs` |
| 6. Refresh and track | New entries since the last run, removed entries flagged, the person's decisions saved per candidate and read back | `references/collection.md` (refresh), `references/reports.md` (decisions) |

Phases 3 to 6 repeat. Expect the first pass to take a few hours of agent time and refreshes to take under an hour.

## Phase 1: frame it before searching

Ask only the questions whose answers change what gets collected or how it is ranked, and suggest an answer for each. Typical ones: what is the result for (that sets "ready"), the hard ceiling (price, date, size), the scope (areas, categories, sub-types), what is explicitly out, and whether anything already known should be treated as the benchmark. Write the answers into the brief and into `SCHEMA.md` (copy `assets/SCHEMA.template.md`). The hard limits become `ready` in `rules.mjs`, exactly as the person stated them, and stay that way: when too few candidates pass, say so and show the near misses beside them (each with the limit it misses), never loosen `ready` to fill a list. A call list padded with cars at twice the mileage the person allowed looks complete and wastes their afternoon. Some limits are almost never published (a supplier quoting in EUR, monthly capacity, a venue's February rate): put those in `outreach.ask` so that "not stated" means "ask in the first message", not "fails". A stated value that fails is still a miss. Without this, an honest search ends with an empty list because nobody publishes the one thing you would ask anyway.

Name the kind of candidate that can do the job, and the near kinds that cannot. For aluminium brackets the kind is a CNC machining shop that mills or turns parts for customers; a die caster, a stamping or sheet-metal shop, a plastics or wood shop, a machine seller and a trading company all turn up in the same searches and directories, and none of them can take the order. The kind is the candidate's main business, not one service among several: a plastics shop that also machines some aluminium, or a foundry that finishes its own castings, is a near kind. Put the kinds in the schema as `kind` (allowed values for both lists), make the good kinds part of `ready`, and classify each record from its own words, with the deciding sentence in `kind_quote`. A score built on certificates and country will happily rank a die caster second; the kind is what keeps it off the list. Everything downstream reads that file, so agents and later sessions stay consistent without re-deriving the rules.

While framing, also commission the background research that does not produce candidates but changes how they are judged: regulations, market rates, typical terms, risks. In the office search that was the legal status of residential units used as offices, which turned out to be the biggest risk and reshaped the whole plan. Run it in parallel with collection, with sources cited, and mark anything the researcher could not verify as unverified.

## Phase 2 and 3: collect from everything, in one schema

The rules that made collection reliable:

- **One record schema, written down once.** Every agent gets the same `SCHEMA.md`: the fields, allowed values for categorical fields (`office_use: office only | office or home | ... | not stated`), the scope that decides whether a record is kept, and the instruction to write `null` rather than guess. Add two bookkeeping fields to every record: `detail_fetched` (was the full page read, or only the search card) and `status` (`live | removed | price_changed | updated`, with a `change_note`).
- **One agent per source, all at once, and one raw file per source.** Where the tool cannot run sub-agents, work through the sources one at a time with the same briefs and files. Give each a brief that names the site, the searches to run (every results page, newest first when refreshing), the output file, and the access method that works for that site. Tell them to write the output file every ~25 records so partial work survives, and to return a short report: counts per search, detail pages opened, anything blocked. When one agent covers several sources (a region, a group of small sites), it still writes `raw/<source>.json` per source, never one file per agent: the source is what the merge, the refresh and the person's checks are keyed on.
- **Read detail pages for the candidates that could matter, cards for the rest.** State the rule in the schema ("open the page for anything whose card suggests X"), so coverage is wide and depth goes where it pays. A search page often shows only the first 20 or so: reach the rest through further pages, the site's own filters, or its sitemap (`fetch.mjs status` lists the sitemaps robots.txt names), and open the detail page of every listing whose card could pass the hard limits. A run that read 10 search cards with rounded figures missed what a run that opened all 20 detail pages saw.
- **Check coverage before ranking.** Count candidates per partition (country, area, model). A partition with fewer than three gets one more source pass (for a country: its export promotion directory, an industry association or cluster member list, a trade fair exhibitor list), or is named as thin in the final message. Rows that are out of scope by the schema do not go in the table to make it look full; keep them as leads in `leads.json`.
- **Capture the exact wording that decided a label** (`office_quote`, or whatever the equivalent is), copied from the page, never a sentence you compose. Labels assigned by keyword rules are wrong sometimes; the quote lets a person check in two seconds. Counts or summaries you work out yourself go in `notes`.
- **A value is stated only when the source states that field.** A figure from a neighbouring field is not the field's value: a lot-size range on a profile is not a minimum order, one product's minimum is not the supplier's, a sample price is not a quote. Keep it in its own field or in `notes` and leave the field null. A guessed value ranks a candidate for a reason that is not true, and nobody can see it happened.
- **Fetch every page through `scripts/fetch.mjs`, and so does every agent and every script an agent writes.** `node <skill>/scripts/fetch.mjs <project> get <url>` reads the site's robots.txt (including the sections addressed to the running provider's crawlers, set with `fetch.mjs <project> agents`, which win over `*`), refuses a site's pages until its terms verdict is recorded (`fetch.mjs <project> rules <host> allowed|forbidden "<the line that decided it>" <terms-url>`, after reading the terms page with `--purpose rules`), stops for good at the first refusal (block page, CAPTCHA, challenge, login wall), waits once on a rate limit, saves the page exactly as fetched under `rawpages/<host>/`, and logs every request with its time, status and hash in `requests.tsv`. Read the terms the same way for every site: `fetch.mjs <project> terms-scan <saved terms page>` classifies them as `ban` (a clause against robots, crawlers, scraping or automated tools: forbidden), `conditional` (automated access limited by load or rate: allowed, gently), `reuse` (copying or republishing needs permission: allowed, because research reads and cites, it does not republish) or `none`, and `rules ... --class` refuses a verdict that does not match its class. Terms that cannot be read (a page built by script, an error) are not a ruling: that site goes on the manual-check list and is not collected. Two agents ruling the same kind of notice two ways is how a run ends up both too strict and too loose. Exit code 3 means do not try that site again by any route; it goes on the person's manual-check list. A refusal also covers the same site under another domain (`example.com` after `example.co.uk` disallows everything): the helper refuses those too. Local files (an export, an offline copy) go through it as well: `get <path> --as <original url>` copies, hashes and logs them. Rules are only as good as the code that runs them: a sub-agent's own curl loop kept requesting two sites after their challenge pages, and a robots check that read only the `*` section let a run fetch 60 pages from a site that bars the running provider's crawler by name.
- **Record a stated limit that contradicts the brief.** When a page says something that rules the candidate out (a supplier's "up to 500 pieces per year" against a brief of 500 a month, "families only", "no aluminium"), copy it into `conflicts` as `{limit, quote}`. The page shows it on the row, and the action list keeps that row off the main list; a high score built on the fields that were stated must not hide the one that was stated against.
- **Keep every fetched page as fetched.** Put its path in the record (`page_file`, which `fetch.mjs` prints) and never edit or delete it, even to strip characters your own writing avoids. Those copies, with `requests.tsv`, are how a person checks a row and a claim about access.
- **Save every scraper script into the project** (`scripts/`), never only in a scratch folder. The second refresh of the office search lost an afternoon rebuilding scripts a temp folder had dropped.

`references/collection.md` has the access ladder (`fetch.mjs`, the site's own search API where its rules allow it, a browser tool if the agent has one), what to do about rate limits and shared browsers, how to brief the agents, and how to run a refresh.

## Phase 4: merge copies, then score

Copies are the norm: the same candidate posted by several agents, on several sites, at several prices. The person wants one row per real thing, with every copy linked and the reason it was merged stated.

- Merge with union-find over explicit rules (same id across sites that share ids; same contact number; same partition + size within a tolerance + same price + same lister or similar title), each with guards that stop chains from gluing different things together (never across different numbered sub-areas, floors, sizes more than 5% apart, prices more than 40% apart). Keep a `nomerge` list for pairs the person has confirmed are different.
- Downgrade labels that came from boilerplate (an agency sign-off saying "we also have administrative, medical, residential..." is not permission for this unit). Print how many rows changed so the regex can be sanity-checked.
- Let the person's knowledge beat the heuristics: a notes file keyed by source id carries their label, note, a score for the "team feedback" factor, an optional `pin` (keep on the action list regardless of rank) and optional field overrides.
- Score out of 100 with named factors and weights, and keep the per-factor breakdown on each row. A score nobody can explain gets ignored; one that shows "price 10/10, layout 4/10" gets argued with, which is the point.
- When copies of one candidate disagree on a field that decides fit (the kind of business, the gearbox), list the field in `watch` in `rules.mjs`: the engine records the disagreement on the row as a conflict, and the action list keeps the row off until someone settles it. One source calling a stamping shop a machining shop is how it reached an RFQ list.
- Key everything the person adds (notes, numbers, decisions, pins) by **source id, never by rank**. Ranks move on every rebuild.
- Rewrite the page's explanation for the domain: `how` (the factors and weights) and `mergeHow` (what makes two entries the same) in `rules.mjs`. Text copied from the example describes office floors and sizes and is wrong anywhere else.

`scripts/build.mjs` is the generic engine (load, normalize, merge with guards, apply overrides, score, render). It reads a per-project `rules.mjs` for the parts that are domain-specific; `scripts/rules.example.mjs` is the office version to adapt. `references/merging-and-scoring.md` explains each rule and the failures that produced it.

## Phase 5: publish the same three outputs every time

People engaged with the results because each output answered one question:

1. **Research page** ("what exists?"): stats strip, search box, a preset button for the person's own "ready" filter, a ▾ filter on every column listing its values with counts, sortable table on desktop and cards on phone, click a row for the full record (quote, terms, notes, fit breakdown, every copy with its status), a "show removed" toggle, and a short "how the score and merging work" note. Built from `scripts/page.html`.
2. **Action list** ("who do I contact first?"): the top N by score plus pinned favourites, one card per contact (candidates sharing a number get one merged message), the links to every live copy, a ready-to-send message in the person's voice and language, and a decision control per candidate that survives rebuilds: saved to a shared store where the page is hosted with one (visible to the whole team), otherwise in the browser, with an Export button that writes `decisions.json` for the project.
3. **Plan** ("what happens each day?"): the decisions someone else still owes, a day-by-day table with gates, the shortlist with live status, money to have ready, what goes in an offer, a paste-ready update for the team channel, and a "if something goes wrong" table.

End every collection report and final message with what was not collected and why, from `node <skill>/scripts/fetch.mjs <project> report` (every site tried, pages read, and the reason for each one left out). The person needs that list to check those sites by hand, and a list written from memory leaves some out.

Build the action list with `node <skill>/scripts/outreach.mjs <project>` (selection, one card per contact, the checks, the decision control; the domain's message, facts and exclusions come from the `outreach` export in `rules.mjs`) and the plan with `node <skill>/scripts/plan.mjs <project>` from a `plan.json` of dated rows (it reads the same selection, so the two never disagree). Writing the message and the day table is the work; the pages are not. Put the person's fixed wording (a greeting, a closing line) in `outreach.phrases`, copied character for character from where they gave it (the agent's saved notes, an earlier message); the build fails if any message drifts from it, because a paraphrase of someone's own sign-off reads as not theirs.

Plus a **handoff note** whenever a session ends: goal, decisions and constraints, live links with the file each republishes from, the pipeline, current state, next steps. `references/reports.md` has the section lists, the decision-tracking pattern and the design rules (use the person's design system when they have one; otherwise the drafting-sheet defaults in `scripts/page.html`).

## Phase 6: refresh and track

A refresh ends with the same three outputs as a first pass: the research page, the action list and the plan. If the project never had an action list or a plan, create them now (an `outreach` section in `rules.mjs`, a `plan.json`); a refresh that reports what changed but not who to call and what happens next answers half the question. `build.mjs` warns when either is missing or older than the build.

A refresh is: read the saved decisions back first (the shared store if the page has one, otherwise the project's `decisions.json`; ask the person to export it from the page if theirs is newer) and prefer them over `status.json`; collect new entries since the last run (newest first until the cutoff date, skipping known ids: a known id showing a new date was re-posted, not new); re-open every shortlisted entry for liveness and price; write everything to `raw/<source>_<YYYY-MM-DD>.json`; rebuild the research page, the action list and the plan; republish to the same links (or replace the same files); then tell the person what entered, what left, what changed and why.

Name refresh files with the ISO date: `build.mjs` treats the date as the pass, lets the newest pass win for each listing (so `removed` and `price_changed` stick) and fills only the gaps from older passes. It keeps the previous build in `history/`, and `node scripts/diff.mjs <project>` lists what entered, left, was removed or changed, and fails if any of the person's notes is no longer on the same listing. Report from that output, not from memory.

## Things that went wrong, so they do not again

- A merge that keyed on "same area + size + price" glued every 300 m² at 40k in a big district into one row (2,200 units became 1,300). The guards above fixed it.
- Ranks were used as keys for phone numbers; after a rebuild the numbers sat on the wrong units. Key by id.
- Removed pages on one site still show the old ad with a small "no longer available" line; a fetch summary read them as live. Test for the exact phrase.
- Several agents appended to one shared file and one overwrote another's helper script. Give each agent its own output file and its own scratch folder; merge afterwards.
- Browser tool calls time out (one tool cut them at about two minutes); batch 10 to 15 page visits per call and persist between calls.
- Two agents merged a favourite into a different unit and the person's note moved with it. `nomerge.json` plus a note on the row ("probably the one you visited, confirm") is the fix.
- A refresh marked two listings removed and one repriced, and the rebuilt page still showed them live at the old price: the engine kept the older record whenever the dates tied. It now takes the newest pass; name refresh files by date.
- A supplier run re-sent refused requests with a browser user agent and asked a site whose robots.txt disallows everything, then told the person those sources were left alone. Rules first, refusals final, and say exactly what was tried.
- A supplier shortlist put a die caster, a plastics shop and a stamping shop among the eight to email first, because nothing checked what kind of business each was. `kind` and `kind_quote` now do, and `outreach.mjs` warns about any listed row without a `kind_quote`.
- A supplier run ranked a small plastics machining shop first because it also lists aluminium. The kind is the main business.
- A supplier run collected from one site whose terms it could not read and left two others alone. Unread terms now always mean a manual check.
- A supplier run kept a shop on its RFQ list although one source said stamping and its own site said machining, and held back its best supplier because a contact form's example text ("ornek@mail.com") looked fake. Disagreements are now conflicts (`watch`); a form's placeholder is not the company's data.
- A supplier run padded its table with 13 machine-tool makers it knew were out of scope and reached five shops in one region. Coverage is counted per partition before ranking; out-of-scope rows go to leads.
- A supplier run's action list came out empty because "quotes in EUR" was a hard limit and no supplier states it on a website. `outreach.ask` turns such limits into questions.
- A terms page built by script came back as a few words of navigation, and the scan read that as "nothing found". `terms-scan` now calls it unreadable; read it by hand or record `--class unread`, which the access report flags.
- One run ruled a no-copy notice as forbidding automated access and two similar notices as not. `terms-scan` and `--class` make the ruling the same everywhere.
- A refresh skipped the action list and plan because the project had none. A refresh now creates them.
- A car run dropped the 80k km limit from `ready` to fill its call list; a supplier run ranked second a shop whose own page said "up to 500 pieces per year" against a brief of 500 a month. Hard limits stay hard; near misses and stated conflicts are shown apart.
- A run paraphrased the person's fixed closing line. Fixed phrases are copied and checked by the build.
- A run fetched a directory's `.com` domain after its `.co.uk` domain refused, and its final message left out half the sites it could not collect. The helper now treats sister domains as one site, and `fetch.mjs report` writes the list.
- A venue run read only the `User-agent: *` section of robots.txt and fetched 60 pages from a site that disallows the running provider's crawler by name; a later run's sub-agent wrote its own retry loop. Both are why every request now goes through `fetch.mjs`.

Read `references/lessons.md` for the full list with the symptom, cause and fix for each.
