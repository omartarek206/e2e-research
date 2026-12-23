# Lessons, as symptom, cause and fix

Each of these cost time once. Read this before the first collection run and again before a refresh.

| Symptom | Cause | Fix |
|---|---|---|
| Unit count dropped from 3,400 to 2,200 after a "better" merge | Same area + close size + same price chained across a big district: A~B, B~C, so 24 different flats became one row | Group-level guards (sub-area set, floor family set, size range within 5%, price range within 40%) checked at every union; big districts require same lister or similar title |
| A favourite's phone number showed on a different unit after a rebuild | Numbers were keyed by rank; ranks moved | Key every person-supplied fact by source id |
| Four taken-down ads marked live | The removed page still shows the old ad; a summarizer missed the small "no longer available" line | Test for the exact phrase; also check for missing contact buttons and gallery counters |
| A batch file emptied mid-run | Two agents wrote the same helper script path and one appended to the other's output | Own output file and own scratch folder per agent; merge afterwards |
| Browser call "timed out after 120 s" | A loop visited 18 pages in one call | 10 to 15 visits per call, keep results in page state, persist between calls |
| Scraper scripts gone on the next refresh | They lived in the session scratchpad, which is cleared | Copy them into the project's `scripts/` the same day |
| "Office use" on 44 listings that never mentioned offices | Agency sign-off boilerplate in every ad | Downgrade when the quote matches sign-off phrases and the title has no genuine keyword; print the count |
| The person's visited unit merged with a flat two floors up | Floor unknown on one record matched everything | `any` floor falls back to type agreement; `nomerge.json` for confirmed pairs |
| The person's confirmed favourite dropped off the action list | The scraper labelled it "contradictory" and the filter excluded it | `pin: true` and a field override in `team.json`; overrides beat heuristics |
| A listings site answered 403 with a terms warning | The site forbids automated access | Stop. Record it in the source table. The person reads it in the app |
| A listings site's detail pages all showed a CAPTCHA | A headless browser was tried after the shared browser was busy | A CAPTCHA is a refusal: stop and list the site for a manual check; never switch tools to get past a site that is refusing |
| A marketplace search only ever returned 24 items | Infinite scroll does not load in the browser tab | Run each query in several price bands and several phrasings |
| Arabic digits broke price parsing | ٠-٩ not recognized | Normalize Arabic-Indic digits before any regex |
| The same ad counted 17 times | Reposts with new ids on a marketplace | Merge rule on identical description text plus seller; note "repost" |
| A listing's headline rent was the home rate, the office rate was in the text | Sites show one price field | Store both; the main `rent` is the rate the person would pay; note which the headline shows |
| Page over 3 MB on a phone | Full raw records embedded | Strip null fields; embed quotes, not descriptions |
| wa.me link opened a landing page on desktop | wa.me is for phones | `web.whatsapp.com/send?phone=...` on desktop, `wa.me` on phones, switched by user agent |
| Agents spent an hour waiting on one site's rate limit | Eight agents shared one limit | Fewer agents per rate-limited site; accept that the biggest sites take an hour |
| The plan said "sign by the 30th" after the 30th | Dates baked into prose | Generate the plan from a date table and say when the target slipped |
| A refresh marked listings removed and repriced, and the page still showed them live at the old price | The engine kept the older record when both were detail-read with the same listed date | Newest pass wins per listing (refresh files named `<source>_<YYYY-MM-DD>.json`); older passes fill gaps only |
| The page header said 47 entries after a refresh of 26 listings | Every raw record was counted, including re-reads | `meta.raw` counts distinct listings; `meta.records` keeps the record count |
| A supplier page explained its merge by "partition, size, floor and a price" | The page template carried the office wording | `how` and `mergeHow` in `rules.mjs`, written for the domain |
| 18 suppliers shown as "no minimum (stated)" | A directory lot-size range starting at 1 was read as the minimum order | A value counts only if the source states that field; neighbouring figures go in their own field or notes |
| A quote field read "14 of 10 parts" | The collector composed the sentence and stored it as a quote | Quotes are copied text; anything worked out goes in notes |
| A run fetched a site whose robots.txt disallows everything, and re-sent refused requests with a browser user agent, then said those sources were "left alone" | The access ladder said to retry with a desktop agent and nothing said to read the rules first | Read robots.txt and terms before the first request; a refusal ends the attempt; report exactly what was tried |
| A row's year and mileage could not be checked after the run | The fetched pages were deleted at the end | Keep fetched pages in `rawpages/` as fetched, linked from `page_file` |
| Saved third-party pages were edited to remove dashes | The no-em-dash rule was applied to files the run had saved, not written | Style rules apply to what you write; saved pages stay exactly as fetched |
| A run fetched 60 pages from a site whose robots.txt bars the running provider's crawler by name | The check read only the `User-agent: *` section | `fetch.mjs` applies the sections for the provider's crawler names (`agents`, every known AI name when unset), which win over `*` |
| A sub-agent kept requesting two sites after their challenge pages | Its own curl loop did not carry the stop rule | Every request goes through `fetch.mjs`, which marks a refusing host and refuses every later call |
| Raw files mixed several sources, so the per-source checks and refreshes could not tell them apart | Files were named by agent and region | One `raw/<source>.json` per source, whoever collected it |
| A plastics shop that also machines aluminium ranked first among machining suppliers | The kind was read from one listed service, not the main business | Kind is the main business; one service among several makes a near kind |
| One site with unreadable terms was collected and two others were left alone | `unread` could be recorded as allowed, so agents chose | Unreadable terms are not a ruling; the site goes on the manual-check list |
| A terms ruling recorded "classed reuse by terms-scan" instead of the clause | Any text was accepted as the deciding line | `rules ... --from <saved terms page>` checks the quoted line is on the page and the class agrees with the scan |
| Pages were fetched before the site's real terms were read | The run ruled "no terms page found" from a quick look and found the terms later | `rules ... "no terms page found"` needs `--checked <saved homepage>`, and is refused while the homepage links terms |
| The research page's Ready button showed a car whose trim contradicted its gearbox | The page's ready check ignored recorded conflicts | A row with a conflict is never ready on the page or in the action list |
| A run read 10 search cards with rounded km and unknown gearbox where another opened all 20 detail pages | It stopped at the first search page | Reach the rest through further pages, filters or the sitemap; open every detail page whose card could pass |
| A shop on the RFQ list was a stamping shop by one source and a machining shop by another | The merge kept the first value it met | `watch: ['kind']` turns disagreement into a conflict that keeps the row off the list |
| The table was padded with out-of-scope rows and one region was thin | No coverage check before ranking | Count per partition; a thin one gets another source pass or is named; out-of-scope rows go to leads |
| A die caster, a plastics shop and a stamping shop were among the first suppliers to email | Directories list any business with a CNC machine under machining; nothing checked what each mainly does | `kind` and `kind_quote` from the candidate's own words; the good kinds are part of `ready` |
| Two no-copy notices were ruled one way and a third the other | Each agent read the terms its own way | `fetch.mjs terms-scan` classifies ban, conditional, reuse or none; `rules --class` rejects a mismatched verdict |
| A refresh reported the changes but no one to call and no next steps | The project had no action list or plan, so the run skipped them | A refresh creates them when missing; `build.mjs` warns |
| A call list was filled with cars far over the person's mileage limit | `ready` was loosened when too few cars passed | `ready` holds the brief's hard limits unchanged; `outreach.mjs` lists near misses apart |
| A supplier ranked second although its own page capped volume far below the brief | The stated limit was not a field, so the score never saw it | `conflicts: [{limit, quote}]`; the page tags it and the action list keeps the row off the main list |
| Messages paraphrased the person's fixed closing line | The wording rules were read but retyped | `outreach.phrases` holds the exact phrases; the build fails on any drift |
| A run fetched a directory's `.com` domain after its `.co.uk` domain refused | Each domain was checked on its own | `fetch.mjs` treats domains with the same name as one site (`--independent` to override) |
| The final message left out half the sites that were not collected | The list was written from memory | `fetch.mjs report` writes every site with its reason |
| A capacity filter returned nothing on every setting | No row stated capacity | Numeric filter panels say how many rows state the value and can keep the rest |
| Runs skipped the action list and the plan, or did not rebuild them on a refresh | Each project had to write its own generator | `outreach.mjs` and `plan.mjs` are bundled; the project writes only the message and the day table |
