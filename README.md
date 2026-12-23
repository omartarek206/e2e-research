# E2E research (`e2e-research`)

An [Agent Skill](https://agentskills.io/) for searches where the answer is "all of them, deduplicated, ranked, and kept up to date". The agent collects candidates from many websites, marketplaces, directories or documents, puts them in one schema, merges the copies, scores them against the brief, and publishes three pages: a filterable research page, an action list with ready-to-send messages, and a dated plan. It then refreshes them as the person acts on the results.

It works for any domain with many candidates spread over many sources: a place to rent, suppliers, contractors, used cars, venues, jobs, grants. The method came out of a real search across 11 listing sites (7,500 listings, 3,500 real units after merging), and every rule in it is there because something went wrong without it.

## Install

The skill is a folder with `SKILL.md` at its root, so any agent that reads the Agent Skills format can use it.

With the [`skills`](https://www.npmjs.com/package/skills) command-line tool:

```bash
npx skills add omartarek206/e2e-research
```

By hand: clone or copy this folder into your agent's skills directory, for example `~/.agents/skills/e2e-research/` (the shared location many agents read), or the directory your agent's docs name.

## Requirements

- Node.js 18 or later. The scripts use only Node's standard library; there is nothing to install.
- An agent that can run shell commands and read and write files.

Optional, each with a fallback described in `SKILL.md`: parallel sub-agents, a browser tool, a way to host pages with a shared store, and web search.

## Before the first fetch

Tell the fetch helper which AI provider is doing the fetching, so the robots.txt sections addressed to that provider's crawlers apply:

```bash
node scripts/fetch.mjs <project> agents --list     # the presets
node scripts/fetch.mjs <project> agents openai     # for example
```

Until it is set, a page must be allowed by every known AI crawler name and by the `*` section, which is the strictest reading; providers without a preset (none published yet) stay unset. Aliases such as `claude`, `codex` and `gemini` work, an unknown word is refused, and `--name <name>` adds a robots.txt name the provider publishes. Presets come from each provider's published crawler documentation; check that page and open a pull request when a provider adds or renames a crawler.

## What is in it

| Path | What it is |
|---|---|
| `SKILL.md` | The method: frame, inventory sources, collect, merge and score, publish, refresh |
| `references/` | Collection and access rules, merging and scoring, the three pages, and lessons as symptom, cause and fix |
| `scripts/fetch.mjs` | The only way the skill fetches pages: robots.txt and terms checks, refusal stop, request log, saved copies |
| `scripts/build.mjs` | The merge, score and render engine, driven by a per-project `rules.mjs` |
| `scripts/outreach.mjs`, `scripts/plan.mjs` | The action list and the plan |
| `scripts/diff.mjs` | What changed between two builds |
| `scripts/rules.example.mjs` | A worked example (renting an office) to adapt |
| `assets/` | Templates for the record schema and the handoff note |

## Access rules

The fetch helper reads robots.txt and the site's terms before collecting, stops for good at the first refusal (a block page, CAPTCHA or login wall), and never retries a refused site by another route. Sites it cannot collect go on a manual-check list for the person. Keep it that way if you change the code.

## License

MIT, see `LICENSE`.
