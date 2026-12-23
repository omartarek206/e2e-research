# Reports: the research page, the action list, the plan, the handoff

Four outputs, each answering one question, each rebuilt to the same file (and republished to the same link, where the agent can host pages) so the person's bookmarks keep working.

## 1. Research page ("what exists?")

Built by `scripts/build.mjs` from `scripts/page.html`. Sections, top to bottom:

- **Index strip**: a mono label (`R.01 · <search name>`) and the build date.
- **Title and lede**: counts (raw entries, merged units, sources), the ranking's purpose in one sentence.
- **Stat tiles** in a 1 px-gap grid, each with a mono index (`M.01 · Live units`), a big figure and a caption: live units, "ready" units, merged rows, rows with a contact, removed since last check.
- **Tools row**: search box (title, area, notes, lister, quote), the preset button for the person's "ready" filter, Clear filters, Show removed toggle, the shown count.
- **Filter buttons**, one per column, each opening a small panel: value checkboxes with counts for categorical and multi-value columns, min and max for numeric ones. A numeric panel says how many rows state the value ("6 of 31 state this") and offers to keep the ones that do not; when no row states it, it says so and suggests asking, rather than offering a filter that empties the table. Active filters show as chips with an ×.
- **Conflicts with the brief** (`conflicts`) show as a tag on the row and first in its detail panel.
- **The table** (desktop, min-width about 1,240 px inside its own horizontal scroll) with sortable headers and a ▾ filter on each; **cards** (phone, under 760 px) with the same data. A row or card opens the detail grid: listing title and street, the deciding quote, layout, price and terms, notes with change and team notes, contact with WhatsApp links, the fit breakdown, every copy with its status and the merge reason.
- **Show more** paging at 120 rows.
- **"How the score and merging work"** in a `details` block: the factor weights (`how` in `rules.mjs`), the merge rules and guards (`mergeHow`), the warning that labels are keyword-derived. Write both for the domain; the example's text is about offices.

Keep the page under about 3 MB so it loads on a phone: strip null fields from the embedded JSON, and keep raw descriptions out of it (quotes only).

## 2. Action list ("who do I contact first?")

Built by `scripts/outreach.mjs` from `merged.json` and the `outreach` export of `rules.mjs` (`message`, `facts`, `subject`, `exclude`, `top`, `cc`); it writes `actions.json` (the selection, which `plan.mjs` also reads) and `publish/<slug>-actions.html`. The page keeps decisions in the browser unless it is hosted with a shared store (see "Decisions saved on the page" below). Its parts:

- **Questions, not filters**: fields in `outreach.ask` (limits that are rarely published, such as quoting currency or capacity) do not knock a row out when unknown; each card lists them as things to ask. A stated value that fails is still a miss.
- **Kind check**: before a card goes out, its row needs a `kind_quote` showing it is the kind of candidate that can do the job; `outreach.mjs` lists rows without one. Open each such row's own page and settle it; a wrong kind becomes a conflict and leaves the list.
- **Near misses**: rows that miss exactly one hard limit, or pass them but state a conflict, listed after the cards with what each misses. They are never mixed into the main list.
- **Fixed phrases**: `outreach.phrases.open` and `.close` hold the person's own greeting and closing, copied exactly; the build fails if a message does not start and end with them.
- **Selection**: the top N "ready" rows by score, excluding stale entries (posted before a date the person picks), plus every row with `pin: true` that is live and has a contact. Pinned rows are labelled as such instead of showing a rank.
- **One card per contact**: rows that share a phone number become one card with one numbered message. Assert before publishing that no number appears on two cards and no selected row is removed.
- **Per card**: rank, title linking to the best live copy, facts line (size, price with the alternative rate in brackets, baths, fit), tags by shape not colour (positive tags carry a 7 px accent square, uncertain ones a dashed border, negative ones are faded), the lister, an **Ads** row with a link to every live copy (site name, numbered when a site has several) and a count of taken-down copies, then the **decision** control, the numbers each with a WhatsApp button and a copy button, and the message with a copy button.
- **Messages**: in the person's language and register, from a template they approved (greeting line, who we are without the company name if they prefer, the entry being asked about, two or three standard questions, one to three questions specific to the entry, the closing line). Rules the person sets about wording live in the agent's saved notes (if it keeps any) and in the script's header comment. After first contact, a drafted follow-up replaces the first message on that card.
- **WhatsApp links**: `https://web.whatsapp.com/send?phone=<cc><number>&text=<encoded>` on desktop (wa.me only shows a landing page there) and `https://wa.me/<cc><number>?text=...` on phones; switch by user agent at load. An agent's browser tool is usually not signed in to WhatsApp Web, so tell the person to open the page in their own browser.

### Decisions saved on the page

Decisions are keyed by `k<first listing id>` of the row. Each document: `{stage, unavailable, comment, updatedAt, history: [...]}`. Where they are kept depends on what the agent can do; the page works the same in every case, and the newest copy of each decision wins:

- **Default (any agent):** the browser keeps them. The page's **Export decisions** button saves `decisions.json`; the person (or the agent, if it can) puts it in the project folder. `outreach.mjs` embeds that file in the next build, so the rebuilt page starts from it wherever it is opened, and a refresh reads it. **Import decisions** loads a file back, for example a teammate's export.
- **Optional, a shared store:** where the agent can host the page with a database or key-value store, set `window.decisionStore = { load(): Promise<object>, save(key, doc): Promise }` before the page's script runs. Every viewer then shares one set of decisions, and the agent reads the store back before a refresh.

Stages in order: New, Contacted, Replied, Viewing booked (or Sample received, Quote received...), Visited (Evaluated), Shortlisted. The select offers: the current stage, one step back (undo), and every later stage except the last, which needs the one before it. A separate button toggles `unavailable` at any stage without losing the stage, so "available again" restores it. A comment box per row. Filter buttons per stage plus Unavailable and Has comment; stat tiles count live from the saved state.

On load: paint from defaults (`status.json` seeds the stage), merge the embedded `decisions.json`, then the browser's or the shared store's copy. When wiring a shared store: time-limit the first load to about 10 s with a "may be out of date" note, disable the controls for viewers who cannot write, and send one write per document at a time, only on change.

Before updating the plan, read the decisions back (the shared store, or `decisions.json`) and prefer them over `status.json`.

## 3. Plan ("what happens each day?")

Built by `scripts/plan.mjs` from the project's `plan.json` (title, target, dated day rows with gates, decisions owed, money, offer, scorecard, risks, team update) and the action list's `actions.json`, so the two never disagree. It warns when the target date has passed. Sections: index strip and title with the target date as the accent word; stat tiles counting rows by decision stage; the decisions someone else still owes, each with a recommendation; the day-by-day table (day, what happens, who, done-when, with gates shown as tags); the shortlist table with live status; a viewing or evaluation scorecard in three columns (must-haves that fail the row, the technical checks, the 1 to 5 scores); money or resources to have ready at two price points; what goes in the offer; a paste-ready update for the team channel with a copy button; an "if something goes wrong" table.

Reset the dates whenever the target slips; say so in the lede ("the 30 Nov date slipped") rather than quietly moving them.

## 4. Handoff note (`HANDOFF.md` in the project, from `assets/handoff.template.md`)

Written as a markdown file whenever a session ends or the person asks for one, so a fresh chat continues without re-deriving anything. Sections: goal; decisions and constraints (including the person's wording rules and anything ruled out); live links with sharing level and the file each republishes from; the pipeline (what each file and script does, how to reveal contacts per site); current state with counts and the top rows; next steps with the owner follow-ups still open.

## 5. Design

Use the person's own design system when they have one. Otherwise `scripts/page.html` carries a neutral drafting-sheet layout (system fonts, square corners, hairlines, no shadows, one accent word in the title, status by shape rather than colour) with its tokens at the top of the stylesheet; change the tokens, keep the structure.

Every page: fluid, 16 px side gutter with safe-area insets, tables in their own horizontal scroll, cards under 760 px, light and dark from the same tokens, real controls with focus states, Arabic or other RTL text in a `dir="rtl"` block with a face that has the glyphs.

## 6. Publishing

Each generator writes two files per page under `publish/`: `<slug>.html`, a fragment for hosts that add their own page skeleton, and `<slug>.full.html`, a complete page that opens straight from disk or from any static host. How they reach the person depends on the agent:

- **Default:** give the person the paths of the `.full.html` files, and rebuild them in place so a bookmark or an open tab keeps working.
- **Optional, a hosting tool:** if the agent can publish pages to a link, publish the research page, the action list and the plan to their own links and keep republishing the same files so the links persist. Tell the person who can open each link every time (private, the team, anyone with the link).
