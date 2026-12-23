# Scripts

## Project layout the engine expects

```
<project>/
├── SCHEMA.md            the record schema and scope (from assets/SCHEMA.template.md)
├── rules.mjs            domain rules (start from rules.example.mjs)
├── raw/                 one JSON array per source: <source>.json, refreshes as <source>_<YYYY-MM-DD>.json (the date orders the passes)
├── rawpages/            every page a record was read from, as fetched by fetch.mjs (records point to it with page_file)
├── robots/, sites/      robots.txt copies and each site's robots, terms and refusal verdicts (fetch.mjs)
├── requests.tsv         one line per request: time, URL, status, bytes, SHA-1, verdict (fetch.mjs)
├── plan.json            the day table and plan sections (plan.mjs)
├── actions.json         the action list's selection (outreach.mjs)
├── history/             previous builds, kept by build.mjs as merged_<date>.json
├── team.json            the person's notes by listing id   [{match: [ids], label, note, score, pin?, ...overrides}]
├── contacts.json        {id: [numbers]}
├── status.json          {id: {state, date, label, note, followup: [lines]}}
├── nomerge.json         [[idA, idB, "why"], ...]
├── scripts/             every scraper you write, saved here the same day
├── merged.json          output: {meta, units}
├── crawler.json         which robots.txt names apply (fetch.mjs agents)
├── decisions.json       decisions exported from the action page (embedded by outreach.mjs)
└── publish/<slug>.html  output: the research page (a fragment for hosts that add the page skeleton; .full.html opens on its own)
```

## Run

```
node <skill>/scripts/build.mjs <project>
```

Prints one JSON line with counts (`raw` is distinct listings, `records` every raw record, `passes` the refresh dates) and, on stderr, how many labels the boilerplate rule downgraded. Then open `publish/<slug>.full.html`, or publish `publish/<slug>.html` with the agent's hosting tool if it has one (the same file path keeps the link).

How passes combine: for each `source:source_id`, the record from the newest dated file wins field by field and older passes fill only the fields it leaves null; `status` and `change_note` come from the newest pass alone. Inside one pass a detail-read record beats a card-only one. Every unit gets `first_seen` (the first dated pass that had it; null means the first pass) and `last_seen`.

After a refresh:

```
node <skill>/scripts/diff.mjs <project>
```

compares `merged.json` with the newest build in `history/` and prints what entered, left, was removed or changed, and rank moves, keyed by listing id. It exits with an error if any of the person's notes is no longer on the same listing.

## Adapting rules.mjs

| Export | What it decides | Change when |
|---|---|---|
| `normalize(r)` | numbers as numbers, categorical defaults, token sets for title similarity | fields differ from the office schema |
| `prepare(recs)` | boilerplate downgrades, inferred partitions | the domain has its own noise phrases |
| `idKey(r)` | which sources share ids | cross-posting sites differ |
| `partition(r)` | which records are compared pairwise | the coarse grouping differs (category, city, model) |
| `guard(r)` | sets that must stay single-valued and ranges with tolerance inside one group | what must never be merged differs |
| `same(a, b)` | the pair rule, returning a reason | similarity needs other fields |
| `finish(p, g)` | per-unit fields after collapse (the price the person pays, price spread) | |
| `score(u)` | factors 0..1 and weights | what matters differs; keep `team` as a factor |
| `ready` | the preset filter: the brief's hard limits, exactly | the brief's limits differ; never to make more rows pass |
| `watch` | fields where copies must agree (e.g. `['kind']`); a disagreement becomes a conflict on the row | a fit-deciding field comes from sources that can contradict each other |
| `how`, `mergeHow` | the page's explanation of the score and of merging | always; the example's text describes office floors and sizes |
| `columns`, `detail` | the page | different fields to show |

`fmt` values page.html understands: `rank`, `score`, `main` (bold value with a `sub` field under it), `num` (with optional `sub` and `subLabel`), `year` (a number shown without a thousands separator), `tag` (with `good`, `warn`, `bad` lists), `yes`, `copies`, `lister`, `team`, `status`, `sources`, `month`, `phones` (filter only). Columns with `show: false` are filters only.

## Fetching

```
node <skill>/scripts/fetch.mjs <project> agents <preset>            # once per project: whose robots.txt names apply (agents --list)
node <skill>/scripts/fetch.mjs <project> get <url> [--purpose rules|collect|liveness] [--save <path>]
node <skill>/scripts/fetch.mjs <project> rules <host> allowed|forbidden "<line>" [terms-url] --class ban|conditional|reuse|none --from <saved terms page>
# ("no terms page found" uses --checked <saved homepage> instead of --from)
node <skill>/scripts/fetch.mjs <project> status
node <skill>/scripts/fetch.mjs <project> terms-links <saved homepage>   # links that look like terms (privacy and cookies left out)
node <skill>/scripts/fetch.mjs <project> terms-scan <saved terms page>  # ban | conditional | reuse | none | unreadable, with the deciding lines
node <skill>/scripts/fetch.mjs <project> report                       # writes access-report.md
node <skill>/scripts/fetch.mjs <project> get <file> --as <url>         # local file: copied, hashed, logged
```

A refusal, forbidding terms or a disallow-everything robots.txt on one host also refuses other hosts with the same name (`example.com` after `example.co.uk`); `rules <host> allowed "<why>" --independent` marks a host as a different site.

Prints one JSON line (`ok`, `status`, `verdict`, `file`, `sha1`, `reason`). Exit 0 fetched (404 included), 3 refused or disallowed (never retry that site), 4 robots.txt unreadable, 5 terms verdict missing, 6 rate limited, 7 error. From Python: `json.loads(subprocess.run(["node", FETCH, project, "get", url], capture_output=True, text=True).stdout)`.

## The action list and plan

```
node <skill>/scripts/outreach.mjs <project> [--top 10]
node <skill>/scripts/plan.mjs <project>
```

`outreach.mjs` reads the `outreach` export of `rules.mjs`:

| Key | What it decides |
|---|---|
| `message(card)` | the message for one contact card (`card.units`, `card.phones`, `card.emails`); write it in the person's language and wording rules |
| `subject(card)` | email subject when the card has an email |
| `facts(u)` | the short facts line per row |
| `exclude(u)` | extra exclusions (unavailable for the dates, already rejected) |
| `top`, `cc` | rows taken by score before pinned rows are added; country code for local numbers |
| `phrases` | `{ open, close }`: the person's fixed greeting and closing, copied exactly; the build fails if a message drifts |
| `nearMisses` | how many rows that miss exactly one hard limit (or state a conflict) to list apart; default 5 |
| `ask` | `ready` fields that pages rarely state: unknown means "ask", not "fails"; each card lists them |
| `nearMissTolerance` | how close a numeric limit must be for a near miss; default 0.2 (a year: one year off) |

`plan.mjs` reads `plan.json` (see the header of `plan.mjs` for the fields) and `actions.json`.
