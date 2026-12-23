# <Search name>: candidate record schema

Each source writes ONE file: `<project>/raw/<source>.json` (refreshes: `raw/<source>_<YYYY-MM-DD>.json`), a JSON array of records. An agent that covers several sources writes one file per source. Every page is fetched with `<skill>/scripts/fetch.mjs`, which checks the site's rules, stops at a refusal and saves the page; `page_file` is the path it prints. Write it incrementally (rewrite the whole file every ~25 records) so partial work survives.

## Scope (keep a record only if ALL hold)

- <the transaction, e.g. for rent, monthly; for sale; new or used>
- <the hard numeric band, slightly wider than the person's ceiling so near-misses are visible: price 20,000 to 70,000; size 200 to 600>
- <the places or categories, with their aliases and sub-names>
- Exclude: <compounds / refurbished / daily rentals / resellers / whatever is out>

## Record fields (use null when unknown; never invent)

A value counts only when the source states that field. A figure from a neighbouring field (a lot-size range, one product's minimum, another rate) goes in its own field or in `notes`, and the main field stays null. `*_quote` fields hold text copied from the page, never a sentence you wrote.

```json
{
  "source": "<site key>",
  "source_id": "string id on that site",
  "url": "full listing URL",
  "title": "as shown, original language",
  "<partition>": "normalized: one of <list of allowed values>",
  "<partition>_detail": "street / landmark / sub-zone / sub-category text",
  "type": "one of <allowed types>",
  "<numeric fields>": 350,
  "price": 45000,
  "price_alt": 35000,
  "<ready field>": "one of <allowed values> | not stated",
  "<ready field>_quote": "exact wording that decided it (original language)",
  "<feature flags>": true,
  "kind": "one of <kinds that can do the job> | <near kinds that cannot> | not stated",
  "kind_quote": "the candidate's own sentence that decided the kind",
  "lister": "agency or person name", "owner_direct": false, "photos": 12,
  "listed_date": "YYYY-MM-DD as shown, or null",
  "detail_fetched": true,
  "page_file": "rawpages/<source>/<id>.html (the page as fetched; never edited or deleted)",
  "conflicts": [{"limit": "volume", "quote": "up to 500 pieces per year"}],
  "notes": "contradictions, archive photo, availability dates, anything odd",
  "status": "live | removed | price_changed | updated",
  "change_note": "e.g. was 45,000 now 40,000"
}
```

## Detail-page rule

Open the detail page for every in-scope record whose card suggests <the shapes that could qualify>. Plain <the common low-value shape> may stay card-only (`detail_fetched: false`).

## Previously tracked entries

`<project>/tracked_urls.txt` lists every URL the person has acted on. Re-open each one that belongs to your source and set `status` and `change_note`. Include removed ones as records too.
