# Collection: sources, access, agent briefs, refreshes

## 1. Source inventory

List every place a candidate could be posted, then group them by how they are reached. For the office search the inventory was: four big listing sites, five small ones, a marketplace behind a login, and the person's own channels (team chat threads, meeting transcripts). The inventory for suppliers would be directories, trade associations, marketplaces, LinkedIn, the client's existing vendor list. The point is the same: write the list down, decide an access method per source, and record what each source turned out to be worth, so the next refresh skips the empty ones.

When the scope spans several countries or areas, inventory per partition, not only globally. Big directories and marketplaces are the first places to refuse automated access, and the ones that stay open tend to cover one region well and the rest thinly. For each country or area, list: its export promotion agency's company directory (CzechTrade, the Polish trade portal, SARIO, HIPA, InvestRomania and their equivalents), industry associations and clusters with public member lists (automotive, aerospace, metalworking), trade fair exhibitor lists (MSV Brno, ITM Poznan, WIN Istanbul and the like), chambers of commerce, and Enterprise Europe Network profiles. The companies' own websites then confirm what the lists say. For listings markets (cars, property, venues), the equivalent is every site that lists in the area plus the dealers and agents with their own sites.

Keep a table like this in the project (`SOURCES.md` or the handoff):

| Source | Reach it with | Worth it? | Notes |
|---|---|---|---|
| listings-site-a.example | browser tool (pages need JavaScript; rules allow automated access) | high | detail pages too; read them in the browser |
| listings-site-b.example | `fetch.mjs`; short ad URLs `/ad/<id>.html` | high | 429 after 3 to 5 fetches, Retry-After about 300 s |
| listings-site-c.example | terms forbid automated access | do not access | the person reads it in the app |
| a marketplace behind a login | browser tool, signed in by the person, where its rules allow it | medium | no dates on items; scroll loads only 24 per search |
| two small classifieds sites | `fetch.mjs` | low | 0 to 4 new per week |

## 2. The access ladder

**Every request goes through `scripts/fetch.mjs`.** Collectors, sub-agents and the scripts they write all call it (`node <skill>/scripts/fetch.mjs <project> get <url>`, or the same through `subprocess` from Python) instead of curl, the agent's own web-fetch tool or their own HTTP code. Rules written in a brief are only followed as far as the code that runs them: a sub-agent's own curl loop kept requesting two sites after their challenge pages, and a hand-made robots check that read only the `*` section let a run fetch 60 pages from a site that bars the running provider's crawler by name. What the helper does, per site:

0. **Knows whose crawler names apply.** `fetch.mjs <project> agents <preset>` records which AI provider is doing the fetching (`agents --list` shows the presets with each provider's published robots.txt names, and aliases such as `claude`, `codex` and `gemini`; an unknown word is refused, and `--name <name>` adds a name the provider publishes). It is saved in `crawler.json`, so every agent and script on the project uses the same names. Until it is set, a page must be allowed by every known AI crawler name and by the `*` section, the strictest reading; a provider with no preset stays unset. Changing it re-reads the saved robots.txt files on the next fetch.
1. **Reads robots.txt** and saves it under `robots/`. Sections addressed to the names set above apply and win over `User-agent: *`; inside a section the longest matching rule wins, Allow on a tie. A disallowed path is refused (exit 3). An unreadable robots.txt (server error, timeout) is treated as "do not fetch" (exit 4).
2. **Requires the terms verdict** before the first ordinary page. Fetch the terms page with `--purpose rules` (usually linked in the footer as Terms, Terms of Use, Conditions or Legal; a privacy policy is not terms), classify it with `fetch.mjs <project> terms-scan <the saved file>`, and record what it says: `fetch.mjs <project> rules <host> allowed|forbidden "<the deciding line>" <terms-url> --class ban|conditional|reuse|none`. One rule for every site and every agent:
   - `ban`: a clause that forbids robots, spiders, crawlers, scraping, data mining or automated tools (including a list item under a "prohibited uses" heading). Forbidden: the site is off the list and the person reads it by hand.
   - `conditional`: automated access limited by load, rate or "our limits". Allowed: few pages, slowly, and say so in the source table.
   - `reuse`: copying, reproducing or republishing content needs permission (a copyright or no-copy notice). Allowed: research reads pages and cites facts with links and short quotes; it does not republish the content. Say so in the source table.
   - `none`: nothing about either, or no terms page found. Allowed. "No terms page found" needs evidence: fetch the homepage with `--purpose rules`, run `fetch.mjs <project> terms-links <saved homepage>`, and record with `--checked <saved homepage>`; the helper refuses the ruling while the homepage links something that looks like terms (Regulamin, Şartlar, Podmínky, ÁSZF, AGB, Termeni and the like). Runs that ruled "no terms page found" first and found the terms later had already fetched pages they had no ruling for.
   - `unreadable` (from the scan, not a verdict): the page has too little text to judge, usually because it is built by script, or the terms URL answers with an error. Look for another readable copy (a PDF, the same terms in another language). If there is none, record what was tried with `rules <host> allowed "<what was tried>" <terms-url> --class unread`: that is a note, not a ruling, so the access report tells the person to check the terms by hand and the helper still fetches nothing from the site. One answer for every such site keeps the run consistent: collecting from one unread site and leaving another alone is the inconsistency a reviewer catches first.

   A page that only sets a cookie and reloads ("Loading...") is a check, and the helper treats it as a refusal.
   Record the ruling with `--from <the saved terms page>` and the deciding clause copied from it: the helper checks that the line is on the page and that the class agrees with what `terms-scan` finds there, so a ruling is always a quote a person can find, never a summary. The helper refuses a verdict that does not match its class, so the same notice gets the same ruling whoever reads it.
3. **Stops for good at a refusal.** HTTP 401, 403, 407 or 451, a challenge or block page (Cloudflare, DataDome, PerimeterX, Incapsula, a CAPTCHA title), or a redirect to a login page marks the host refused in `sites/<host>.json`; every later call for that host is refused without a request (exit 3). Do not try another user agent, tool, mirror or guessed URL.
4. **Waits once on a rate limit** (HTTP 429, honouring Retry-After up to ten minutes), then gives up for now (exit 6). Server errors and timeouts are retried once (exit 7 after that). It spaces requests to one host by the crawl-delay or one second.
5. **Saves every page exactly as fetched** under `rawpages/<host>/` (a refetch with different bytes gets a dated name; nothing is overwritten) and logs every request, allowed or not, to `requests.tsv` with the time, final URL, status, bytes, SHA-1 and verdict. Put the printed `file` in the record's `page_file`.

6. **Treats sister domains as one site.** When a host refuses, has terms that forbid automated access, or disallows everything for us in robots.txt, other hosts with the same name (`example.com` and `example.co.uk`, `www.x.com` and `m.x.com`) are refused without a request. If two domains share a name but are really different sites, record it: `fetch.mjs <project> rules <host> allowed "<why they are different>" --independent`.
7. **Reads local files the same way**: `fetch.mjs <project> get <path or file:// URL> --as <the URL it stands for>` copies the file into `rawpages/local/`, hashes it and logs it, with no robots or terms check. Use it for exports, saved pages and offline copies of a site, so every record still points at a logged copy.

It sends a desktop browser user agent; that is the identity, not a way round a refusal. `node fetch.mjs <project> status` lists every site's robots state, terms verdict and refusal, and `node fetch.mjs <project> report` writes `access-report.md`: every site tried, the pages read, and why each one left out was left out. That report is the source table's access column and the "not collected" part of the final message.

Then, per site, the ways to read it, in order (record which worked):

1. **`fetch.mjs`** for search pages and detail pages.
2. **The site's own search backend**, only where the rules allow the site to be read automatically and its pages answer normally. Many listing sites use a hosted search index (Algolia and similar) whose app id and public key sit in the page's own JavaScript; plain requests to it return the full result set with all card fields, which beats paging through HTML. Never use it to get round a refusal on the pages. Save the request as a script, and log what it fetched in `requests.tsv` the same way.
3. **A browser tool, if the agent has one** (optional; without it, these sites go on the manual-check list): for sites whose rules allow automated access but whose content needs JavaScript or a session. Record the site's verdicts with `fetch.mjs ... rules` first and log the pages you visit in `requests.tsv` by hand, since the browser does not go through the helper. Rules that kept it working:
   - A shared browser often runs one call at a time across all agents ("already running" means wait and retry). Each agent opens its own tab and drives only that tab.
   - Browser calls time out (one tool cut them at about 120 s): visit 10 to 15 pages per call, keep results in the page's global state between calls, and return compact JSON (under about 40 k characters per call); write files with the agent's own tools between calls.
   - When a site hides contact details behind a button ("Call", "Show number"), click it in the browser and read the revealed text; regex for phone numbers after normalizing Arabic-Indic digits.
   - A site that shows numbers only in its mobile app stays masked; ask the person to read those from the app.
4. **Stop.** A page that says automated access breaks the site's terms, or a CAPTCHA that the browser also meets on every page, ends the attempt. Report it; do not route around it with proxies, headless browsers or copied cookies.

The rules check applies whichever rung you use, the browser included. Tell the person exactly what was tried per site ("robots.txt disallows all; not fetched", "403 block page on the first request; stopped"), never just "left alone".

Rate limits (HTTP 429, "Retry-After"): `fetch.mjs` waits once; after that, come back later and never tighten a loop on it. Across parallel agents the limit is usually shared, so fewer agents with longer waits finish sooner than many agents all waiting. Some agent tools block a plain `sleep`; waiting with an `until` loop on the clock worked.

## 3. The record schema

Copy `assets/SCHEMA.template.md` into the project, fill in the domain fields, and put the scope test at the top (keep a record only if all of these hold). What every schema keeps regardless of domain:

- `source`, `source_id`, `url`, `title` (original language), `listed_date` (ISO, as shown; null if the site shows none).
- The categorical field that decides "ready", with an allowed-values list, plus the exact quote that decided it.
- A partition field for merging (area, category, model) with a normalized value list, plus free-text detail.
- Numeric fields as numbers, never strings with units.
- Who posted it (`lister`), whether direct from the owner, how many photos.
- `kind`: what kind of candidate this is, from an allowed list that names the kinds that can do the job and the near kinds that cannot (for suppliers: machining shop that mills or turns for customers; die caster, stamping or sheet-metal shop, plastics or wood shop, machine seller, trading company), with `kind_quote`, the candidate's own sentence that decided it. Directories file a die caster under "CNC machining" because it has one machine for finishing its castings; its own description says what it mainly does.
- `detail_fetched: true|false`, `status`, `change_note`, `notes` (contradictions, "archive photo", "tenant until December").

Write `null` for unknowns. A record that invents a value poisons the merge; a null is harmless.

A value counts as stated only when the source states that field. Two traps that looked like data:

- A figure from a neighbouring field. A directory's lot-size range "1 to 5,000 pieces" is not a minimum order of 1; one product card's minimum is not the supplier's; a weekend rate is not the weekday rate the person will pay. Store it in its own field (`lot_range`, `price_alt`) or in `notes`, and leave the main field null.
- A quote you composed. `<field>_quote` holds text copied from the page. A count you worked out ("14 of 10 parts") or a paraphrase goes in `notes`, where nobody mistakes it for the source.

When the page states something that contradicts the brief (a maximum volume below the person's minimum, a service area that excludes them, a material they cannot use), record it in `conflicts` as `{limit, quote}` with the quote copied from the page. A row with a conflict is never on the action list's main section.

Save the page each record was read from (`fetch.mjs` does it, under `rawpages/<host>/`) and put the path in `page_file`. Keep those files exactly as fetched: do not edit them (not even to remove characters your own writing avoids) and do not delete them when the run ends.

## 4. Briefing a collection agent

Each agent brief should contain, in this order: today's date; the path to `SCHEMA.md` ("read it first and follow it exactly"); the known ids to skip (a file path); the searches to run, with URLs or slugs and filters; the cutoff rule (newest first until older than DATE, or every page on a full pass); the detail-page rule; the path to `fetch.mjs` and that every request, including any script the agent writes, goes through it (exit 3 means stop and report); the site's robots and terms verdict; the access method that works for this site; which agents share the browser; the exact output path; "write the file every ~25 records"; and the report format (counts per search, detail pages opened, removed or changed tracked entries, anything blocked, no em-dashes).

Before ranking, count candidates per partition. A partition under three gets another source pass from its own list above, or the final message names it as thin; do not fill it with out-of-scope rows.

Give every agent its own output files (one per source it covers: `raw/<source>.json`, never one file per agent) and its own scratch folder. Two agents writing one file produced lost lines and an overwritten helper script.

Split a big site across agents by search (one per sub-location or category), not by page range: page boundaries shift while the site adds listings, and a split by page lost and duplicated cards.

## 5. Liveness and change checks

On every refresh, re-open each tracked entry (the shortlist, everything the person has acted on) and record `status`:

- `removed` when the page says so, redirects to search, or 404s. Some sites keep showing the old listing with a small "no longer available" line; test for that exact phrase rather than trusting a summary of the page. A fetch summarizer read four removed ads as live.
- `price_changed` with `change_note: "was 45,000 now 40,000"`. Compare the headline to the stored value; when a listing states separate rates (home vs office, list vs trade), store the rate the person would pay in the main field and the other in its own field, and note which the headline shows.
- `updated` for a refreshed listing with new text.

Include the liveness records in the refresh output so the merge marks the row.

## 6. Running a refresh

1. Read the person's saved decisions back (the page's shared store if it has one, otherwise `decisions.json` in the project, exported from the page) and the handoff note. A decision saved on the page after `status.json` was written wins.
2. Export the known ids from `raw/` (every file) and the tracked URLs from `merged.json` (shortlist plus pinned).
3. One agent per source group, newest first, stop at the cutoff date; open detail pages per the rule; liveness pass on the tracked URLs. A known id that now shows a newer listing date was bumped or re-posted: record it, but it is not a new entry.
4. Write to `raw/<source>_<YYYY-MM-DD>.json` with today's date. `build.mjs` orders passes by that date and the newest pass wins for each listing, field by field, with older passes filling only the gaps; `status` and `change_note` come from the newest pass alone. A file without an ISO date counts as the first pass.
5. Rebuild (the previous `merged.json` is kept in `history/`), run `node <skill>/scripts/diff.mjs <project>`, rebuild the action list (`outreach.mjs`) and the plan (`plan.mjs`, after updating `plan.json`), creating either one if the project never had it (`build.mjs` warns), republish to the same links (or replace the same files), then report from the diff and `fetch.mjs report`: new entries per source, what entered and left the shortlist and why, what was removed or repriced, what was blocked, what could not be dated, and that every note is still on its listing.

## 7. Background research brief

Run alongside collection. Ask for: the rules or law that governs the use the person intends (and recent enforcement); market rates and typical terms by segment; the key dependency (connectivity, delivery lead time, licensing) and how long it takes to add where missing. Require a source URL per claim and an explicit "unverified" on anything inferred. Fold the implications into the plan's decisions section, not into the candidate scores, unless they change a hard filter.
