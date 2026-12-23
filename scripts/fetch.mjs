// The one way to fetch a page for a research project. Every collector, and every script a sub-agent writes, calls this
// instead of curl or its own HTTP code, so the site rules, the refusal stop, the request log and the saved copy happen
// the same way every time, whoever is doing the fetching.
//
//   node fetch.mjs <project> agents <preset> [--name <robots.txt name>]
//        Say which AI provider is doing the fetching, so the robots.txt sections addressed to that provider's crawlers apply
//        (they win over `User-agent: *`). Run it once per project, before the first fetch; it is saved in crawler.json and
//        every agent and script on the project reads it. Presets and aliases (claude, codex, gemini...): `agents --list`.
//        An unknown word is refused; add a name the provider publishes with --name. With no arguments it prints the setting.
//        Not set (or `all`): a page must be allowed by every known AI crawler name AND by the `*` section, the strictest
//        reading; providers without a preset stay here. Setting a preset narrows the check to the provider actually running;
//        never set it to a provider other than the one running.
//   node fetch.mjs <project> terms-scan <saved terms page> [more pages]
//        Classify a site's terms the same way for every site and every agent, in English, Arabic, Turkish, Polish, Czech,
//        Slovak, Romanian and Hungarian keywords. Prints the class and the deciding lines:
//          ban          a clause that bans robots, crawlers, spiders, scraping, data mining or automated tools  -> forbidden
//          conditional  automated access limited by load or rate ("that does not respect our limits")        -> allowed, gently
//          reuse        copying, reproduction or republishing needs permission (a copyright or no-copy notice) -> allowed
//          none         nothing about either                                                                   -> allowed
//          unreadable   too little text to judge (a page built by script): try another readable copy of the terms (a PDF,
//                       another language); if none, the site goes on the manual-check list and is not collected
//        A reuse notice is not a ban: research reads pages and cites facts with links; it does not republish them.
//   node fetch.mjs <project> terms-links <saved homepage> [base url]
//        The links on a page that look like terms of use (privacy and cookie policies left out).
//   node fetch.mjs <project> rules <host> allowed|forbidden "<the terms line that decided it>" [terms-url] [--class ban|conditional|reuse|none]
//        "no terms page found" also needs --checked <saved homepage>; the helper refuses it while the homepage links terms.
//        Any other ruling needs --from <saved terms page>: the quoted line must be on it, and the class must agree with its scan.
//        Record the terms-of-use verdict for a site. Required before the first page of that site (robots.txt and the
//        terms page itself can be fetched before it, with --purpose rules). The class must agree with the verdict:
//        forbidden only for ban, allowed for the rest. Terms that could not be read are not recorded at all: the site stays unruled.
//   node fetch.mjs <project> get <url> [--purpose rules|collect|liveness] [--save <path under the project>]
//        Fetch one page. Prints one JSON line. Exit codes: 0 fetched (including 404 and other plain HTTP answers),
//        3 refused: robots.txt or terms forbid it, or the site refused (block page, CAPTCHA, challenge, login wall);
//          do not retry it by any route, put the site on the manual-check list,
//        4 robots.txt unreachable (treated as "do not fetch"), 5 terms verdict not recorded yet,
//        6 rate limited after one wait, 7 network or server error after one retry.
//   node fetch.mjs <project> get <file path or file:// URL> [--as <original url>]
//        Read a local file (an export, a saved page, an offline copy of a site) the same way: copied into rawpages/local/,
//        hashed and logged. No robots or terms check applies to a local file.
//   node fetch.mjs <project> rules <host> ... --independent
//        Mark a host as not a sister of another refused domain with the same name (see below), with the reason in the line.
//   node fetch.mjs <project> status
//        Every site's verdicts, and the hosts that refused.
//   node fetch.mjs <project> report
//        One line per site: what was collected, or why it was not. Writes access-report.md; paste it into the final message.
//
// Sister domains: when a site refuses, forbids automated access in its terms, or disallows everything in robots.txt, other
// domains with the same name (example.co.uk and example.com, www.x.com and eg.x.com) are treated as the same site and refused.
//
// Files it keeps in the project: sites/<host>.json (robots and terms verdicts, refusal), robots/<host>.txt,
// rawpages/<host>/<name>.html (exact bytes as fetched, never rewritten), requests.tsv (one line per request).
// From Python: subprocess.run(["node", FETCH, project, "get", url], capture_output=True) and read the JSON line.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
// robots.txt user-agent names each provider publishes for its crawlers and user-triggered fetchers (lowercase).
// Check the provider's own crawler page when adding one; a name missing here makes the check looser, never stricter.
// Some providers say their user-triggered fetchers may ignore robots.txt; this helper applies it to every name regardless.
const PRESETS = {
  // support.claude.com/en/articles/8896518 (claude-web and anthropic-ai are older names that robots.txt files still carry)
  anthropic: ['claudebot', 'claude-searchbot', 'claude-user', 'claude-web', 'anthropic-ai'],
  // developers.openai.com/api/docs/bots
  openai: ['gptbot', 'oai-searchbot', 'chatgpt-user'],
  // developers.google.com/crawling/docs/google-extended and .../google-user-triggered-fetchers
  google: ['google-extended', 'google-agent', 'google-gemininotebook', 'google-notebooklm'],
  // docs.perplexity.ai/guides/bots
  perplexity: ['perplexitybot', 'perplexity-user'],
  // developers.facebook.com/docs/sharing/webmasters/web-crawlers
  meta: ['meta-externalagent', 'meta-webindexer', 'meta-externalfetcher'],
  // docs.mistral.ai/robots (read from search snippets of that page, not the page itself: confirm before relying on it)
  mistral: ['mistralai-training', 'mistralai-index', 'mistralai-user'],
  // kimi.ai/policies/kimi-crawlers
  moonshot: ['kimibot', 'kimi-searchbot', 'kimi-user'],
  // xAI, DeepSeek and Alibaba (Qwen) published no robots.txt names when this list was made: leave the setting unset
  // (every name above applies) or add the provider's names by hand once it publishes them.
};
const ALL_KNOWN = [...new Set(Object.values(PRESETS).flat())];
// A block-page title is a refusal at any status. Challenge scripts alone are not: Cloudflare and others load them on ordinary
// pages too (a 404 page carrying one was once read as a block), so they count only with a 503 or 429 answer.
const CHALLENGE_TITLE = /<title>[^<]{0,120}(just a moment|attention required|access denied|security check|bot verification|verify you are human|are you a robot|captcha|pardon our interruption|request blocked|forbidden)[^<]{0,120}<\/title>/i;
const CHALLENGE_SCRIPT = /cf-chl-|\/cdn-cgi\/challenge-platform\/|px-captcha|captcha-delivery\.com|_incapsula_resource|geo\.captcha|hcaptcha\.com\/1\/api|challenges\.cloudflare\.com/i;
const LOGIN = /\/(login|signin|sign-in|log-in|auth|account\/login|users\/sign_in)([/?#]|$)/i;

const [, , projectArg, cmd, ...rest] = process.argv;
if (!projectArg || !cmd) { console.error('usage: node fetch.mjs <project> agents [preset] | get <url> | rules <host> allowed|forbidden "<line>" [url] | status'); process.exit(2); }
const ROOT = path.resolve(projectArg);
const now = () => new Date().toISOString();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const siteFile = host => path.join(ROOT, 'sites', host + '.json');
const readSite = host => { try { return JSON.parse(fs.readFileSync(siteFile(host), 'utf8')); } catch { return { host }; } };
const writeSite = (host, s) => { fs.mkdirSync(path.dirname(siteFile(host)), { recursive: true }); const tmp = siteFile(host) + '.' + process.pid; fs.writeFileSync(tmp, JSON.stringify(s, null, 1)); fs.renameSync(tmp, siteFile(host)); };
const log = row => { const f = path.join(ROOT, 'requests.tsv'); if (!fs.existsSync(f)) fs.writeFileSync(f, 'time\turl\tfinal_url\tstatus\tbytes\tsha1\tverdict\tfile\tpurpose\n'); fs.appendFileSync(f, [now(), row.url, row.final_url || '', row.status ?? '', row.bytes ?? '', row.sha1 || '', row.verdict, row.file || '', row.purpose || ''].join('\t') + '\n'); };
const out = (o, code) => { console.log(JSON.stringify(o)); process.exit(code); };

// ---------- whose crawler names apply (crawler.json) ----------
// robots.txt groups addressed to these names apply to us, and they win over the `*` group.
const AGENTS_FILE = path.join(ROOT, 'crawler.json');
function loadAgents() {
  try { const c = JSON.parse(fs.readFileSync(AGENTS_FILE, 'utf8')); if (Array.isArray(c.agents) && c.agents.length) return { agents: c.agents.map(a => String(a).toLowerCase()), presets: c.presets || [], set: true }; } catch {}
  return { agents: ALL_KNOWN, presets: ['all'], set: false };
}
const AG = loadAgents();
const OUR_AGENTS = AG.agents;
// unset or `all`: the `*` group must allow a path too, not only every named group, so no provider borrows another's permission
const STRICT = !AG.set || AG.presets.includes('all');
const AGENTS_KEY = [...OUR_AGENTS].sort().join(',') + (STRICT ? '|strict' : '');
const AGENTS_NOTE = AG.set ? `robots.txt names: ${AG.presets.join(', ') || 'custom'}` : 'robots.txt names not set for this project, so every known AI crawler name and the * section must all allow a page (strictest); set the running provider with: node fetch.mjs <project> agents <preset>';
// the words people reach for first, mapped to the preset that holds that product's crawler names
const ALIASES = { claude: 'anthropic', codex: 'openai', chatgpt: 'openai', gpt: 'openai', gemini: 'google', kimi: 'moonshot', llama: 'meta' };

if (cmd === 'agents') {
  if (rest.includes('--list')) out({ presets: PRESETS, aliases: ALIASES }, 0);
  const presets = [], agents = [], words = [];
  for (let i = 0; i < rest.length; i++) { if (rest[i] === '--name') { if (rest[i + 1]) agents.push(rest[++i].toLowerCase()); } else if (!rest[i].startsWith('--')) words.push(rest[i].toLowerCase()); }
  if (!words.length && !agents.length) out({ set: AG.set, presets: AG.presets, agents: OUR_AGENTS, note: AGENTS_NOTE }, 0);
  for (const w of words) {
    const n = ALIASES[w] || w;
    if (n === 'all') { presets.push('all'); agents.push(...ALL_KNOWN); }
    else if (PRESETS[n]) { presets.push(n); agents.push(...PRESETS[n]); }
    // an unknown word would match no robots.txt section and quietly fall back to `*`: refuse it
    else { console.error(`"${w}" is not a preset. Presets: ${Object.keys(PRESETS).join(', ')}, all (aliases: ${Object.keys(ALIASES).join(', ')}). A provider with no preset: leave this unset, or add its published robots.txt name with --name <name>.`); process.exit(2); }
  }
  fs.mkdirSync(ROOT, { recursive: true });
  const c = { presets, agents: [...new Set(agents)], at: now() };
  fs.writeFileSync(AGENTS_FILE, JSON.stringify(c, null, 1));
  console.error('saved; robots.txt verdicts already cached for this project are re-read with these names on the next fetch');
  out(c, 0);
}

// a site's "disallows everything for us", worked out from its saved robots.txt groups with the current names
function disallowAllOf(s) {
  if (!s.robots || s.robots.state !== 'read' || !s.robots.groups) return null;
  const root = verdictFor(s.robots.groups, '/'); return root.allowed ? null : `${root.scope}: ${root.rule}`;
}
const agentGroupsOf = s => s.robots && s.robots.groups ? [...new Set(s.robots.groups.filter(g => g.agents.some(a => OUR_AGENTS.some(t => a === t || a.startsWith(t + '/')))).flatMap(g => g.agents))] : [];

// ---------- robots.txt ----------
function parseRobots(txt) {
  const groups = []; let cur = null, lastUA = false; groups.sitemaps = [];
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
    if (k === 'user-agent') { if (!cur || !lastUA) { cur = { agents: [], rules: [], delay: null }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastUA = true; continue; }
    if (k === 'sitemap') { groups.sitemaps.push(v); continue; }
    lastUA = false; if (!cur) continue;
    if (k === 'allow' || k === 'disallow') { if (v) cur.rules.push({ allow: k === 'allow', path: v }); else if (k === 'disallow') cur.rules.push({ allow: true, path: '/' , empty: true }); }
    else if (k === 'crawl-delay') cur.delay = +v || null;
  }
  return groups;
}
const toRe = p => new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$|\$$/, '$'));
function verdictFor(groups, pathq) {
  const ours = groups.filter(g => g.agents.some(a => OUR_AGENTS.some(t => a === t || a.startsWith(t + '/'))));
  const star = groups.filter(g => g.agents.includes('*'));
  const use = ours.length ? (STRICT ? [...ours, ...star] : ours) : star;
  const scope = ours.length ? 'rules for ' + [...new Set((STRICT ? [...ours, ...star] : ours).flatMap(g => g.agents))].join(', ') : use.length ? 'rules for *' : 'no rules';
  // every applicable group must allow the path (the most restrictive of our agents wins); inside a group the longest match wins, Allow on a tie
  for (const g of use) {
    let best = null;
    for (const r of g.rules) if (toRe(r.path).test(pathq) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
    if (best && !best.allow) return { allowed: false, scope, rule: 'Disallow: ' + best.path };
  }
  return { allowed: true, scope, delay: Math.max(0, ...use.map(g => g.delay || 0)) || null };
}

// ---------- sister domains ----------
const SLD = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'or', 'ne', 'go']);
const brandOf = host => { const p = host.toLowerCase().replace(/:\d+$/, '').split('.').filter(Boolean); if (p.length < 2) return p[0] || host;
  return (p.length >= 3 && SLD.has(p[p.length - 2]) && p[p.length - 1].length === 2) ? p[p.length - 3] : p[p.length - 2]; };
function brandRefusal(host) {
  const me = readSite(host); if (me.independent) return null;
  const dir = path.join(ROOT, 'sites'); if (!fs.existsSync(dir)) return null;
  const b = brandOf(host);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    let o; try { o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (!o.host || o.host === host || o.independent || brandOf(o.host) !== b) continue;
    if (o.refused) return `${o.host} refused (${o.refused.reason})`;
    if (o.terms && o.terms.verdict === 'forbidden') return `${o.host}'s terms forbid automated access ("${o.terms.line}")`;
    const all = disallowAllOf(o); if (all) return `${o.host}'s robots.txt disallows everything for us (${all})`;
  }
  return null;
}

// ---------- one HTTP request ----------
async function request(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en,ar;q=0.8' }, redirect: 'follow', signal: ctl.signal });
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, final_url: r.url, buf, retryAfter: r.headers.get('retry-after') };
  } catch (e) { return { status: null, error: e.name === 'AbortError' ? 'timeout' : (e.cause && e.cause.code) || e.message }; }
  finally { clearTimeout(t); }
}
function refusal(res, url) {
  if ([401, 403, 407, 451].includes(res.status)) return `HTTP ${res.status}`;
  const head = res.buf ? res.buf.subarray(0, 60000).toString('utf8') : '';
  if (CHALLENGE_TITLE.test(head)) return `challenge or block page (HTTP ${res.status})`;
  if ([429, 503].includes(res.status) && CHALLENGE_SCRIPT.test(head)) return `challenge page (HTTP ${res.status})`;
  // a tiny page that only sets a cookie and reloads ("Loading...") is a check, not content
  if (res.buf && res.buf.length < 4000 && /location\.reload|location\.replace|document\.cookie\s*=|http-equiv=["']?refresh/i.test(head) && !/<a\s[^>]*href=/i.test(head)) return `script or cookie check page (HTTP ${res.status}, ${res.buf.length} bytes)`;
  if (res.final_url && LOGIN.test(new URL(res.final_url).pathname) && !LOGIN.test(new URL(url).pathname)) return 'redirected to a login page';
  return null;
}
function saveName(host, url, wanted) {
  if (wanted) return path.join(ROOT, wanted);
  const u = new URL(url); const slug = ((u.pathname + (u.search || '')).replace(/^\/+/, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 100) || 'index');
  const h = crypto.createHash('sha1').update(url).digest('hex').slice(0, 8);
  return path.join(ROOT, 'rawpages', host, `${slug}__${h}.html`);
}
function keep(file, buf) {
  // never rewrite a saved page: a later fetch of the same URL with different bytes gets a dated name
  let f = file;
  if (fs.existsSync(f) && !fs.readFileSync(f).equals(buf)) f = f.replace(/(\.[a-z]+)?$/i, m => `__${now().slice(0, 19).replace(/[:T]/g, '-')}${m || '.html'}`);
  fs.mkdirSync(path.dirname(f), { recursive: true }); if (!fs.existsSync(f)) fs.writeFileSync(f, buf);
  return path.relative(ROOT, f);
}

async function robotsFor(host, proto) {
  const s = readSite(host);
  if (s.robots) {
    // the names may have changed since this robots.txt was read: work the summary out again from the saved groups
    if (s.robots.state === 'read' && s.robots.agents_key !== AGENTS_KEY) { s.robots.agents_key = AGENTS_KEY; s.robots.agent_groups = agentGroupsOf(s); const all = disallowAllOf(s); if (all) s.robots.disallowAll = all; else delete s.robots.disallowAll; writeSite(host, s); }
    return s;
  }
  const url = `${proto}//${host}/robots.txt`;
  let res = await request(url);
  if (res.status == null || res.status >= 500) { await sleep(5000); res = await request(url); }
  const why = res.status != null ? refusal(res, url) : null;
  if (why) { const file = keep(path.join(ROOT, 'robots', host + '.refusal.html'), res.buf); s.refused = { at: now(), reason: 'robots.txt: ' + why, file }; s.robots = { state: 'refused' }; writeSite(host, s); log({ url, status: res.status, verdict: 'refused', file, purpose: 'rules' }); return s; }
  // only a 200 is a robots.txt; a 202 or other 2xx (WAF placeholders answer this way) is unreadable, which means do not fetch
  if (res.status == null || res.status >= 500 || (res.status >= 200 && res.status < 300 && res.status !== 200)) { s.robots = { state: 'unreachable', detail: res.error || `HTTP ${res.status}`, at: now() }; writeSite(host, s); log({ url, status: res.status, verdict: 'error', purpose: 'rules' }); return s; }
  if (res.status >= 400) { s.robots = { state: 'none', detail: `HTTP ${res.status}: no robots.txt, nothing disallowed`, at: now() }; writeSite(host, s); log({ url, status: res.status, verdict: 'not-found', purpose: 'rules' }); return s; }
  const txt = res.buf.toString('utf8');
  const file = keep(path.join(ROOT, 'robots', host + '.txt'), res.buf);
  const parsed = parseRobots(txt);
  s.robots = { state: 'read', at: now(), file, groups: parsed, sitemaps: parsed.sitemaps, agents_key: AGENTS_KEY };
  s.robots.agent_groups = agentGroupsOf(s);
  const all = disallowAllOf(s); if (all) s.robots.disallowAll = all;
  writeSite(host, s); log({ url, status: res.status, bytes: res.buf.length, sha1: crypto.createHash('sha1').update(res.buf).digest('hex'), verdict: 'ok', file, purpose: 'rules' });
  return s;
}

if (cmd === 'status') {
  const dir = path.join(ROOT, 'sites'); const rows = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) : [];
  out(rows.map(s => ({ host: s.host, robots: s.robots && s.robots.state, disallow_all: disallowAllOf(s), agent_groups: agentGroupsOf(s), names: AG.presets.length ? AG.presets : OUR_AGENTS, sitemaps: s.robots && s.robots.sitemaps || [], terms: s.terms && s.terms.verdict, refused: s.refused || null, sister: s.sister || null, disallowed: s.disallowed || null })), 0);
}

if (cmd === 'report') {
  const dir = path.join(ROOT, 'sites'); const sites = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) : [];
  const logf = path.join(ROOT, 'requests.tsv'); const lines = fs.existsSync(logf) ? fs.readFileSync(logf, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t')) : [];
  const okPages = h => lines.filter(r => { try { return new URL(r[1]).host === h && r[6] === 'ok' && r[8] !== 'rules'; } catch { return false; } }).length;
  const rows = sites.map(s => { const n = okPages(s.host);
    const why = s.refused ? `refused: ${s.refused.reason}` : s.sister ? `not fetched, same site under another domain: ${s.sister}` : s.terms && s.terms.verdict === 'forbidden' ? `terms forbid automated access: "${s.terms.line}"`
      : disallowAllOf(s) ? `robots.txt disallows everything (${disallowAllOf(s)})` : s.robots && s.robots.state === 'unreachable' ? `robots.txt unreadable (${s.robots.detail}), treated as do not fetch`
      : s.termsUnread ? `terms could not be read as text (${s.termsUnread.line}): check them by hand` : !s.terms ? 'terms not checked, nothing collected' : n ? '' : (s.disallowed ? `robots.txt disallows the pages needed (${s.disallowed.rule})` : 'nothing collected');
    const unread = s.terms && s.terms.class === 'unread' ? `terms could not be read as text (${s.terms.line}): check them by hand` : '';
    const ruled = s.terms && s.terms.verdict === 'allowed' ? `terms ${s.terms.class || 'ruled'}: "${String(s.terms.line).slice(0, 140)}"` : '';
    return { host: s.host, pages: n, status: n && !why ? 'collected' : n ? 'partly collected' : 'not collected', why: [why, unread].filter(Boolean).join('; ') || ruled }; })
    .sort((a, b) => (a.status === 'collected' ? 0 : 1) - (b.status === 'collected' ? 0 : 1) || a.host.localeCompare(b.host));
  const md = ['| Site | Pages read | Status | Why |', '|---|---|---|---|', ...rows.map(r => `| ${r.host} | ${r.pages} | ${r.status} | ${r.why.replace(/\|/g, '/')} |`)].join('\n');
  fs.writeFileSync(path.join(ROOT, 'access-report.md'), `# Access report\n\nEvery site this project tried, from sites/ and requests.tsv. Sites that were not collected need a manual check by the person.\n\n${md}\n`);
  console.log(md); process.exit(0);
}

// ---------- terms classification (one rule for every site) ----------
const BAN = /\b(robots?|spiders?|crawl(er|ers|ing)?|scrap(e|es|ing|er|ers)|harvest(ing)?|data[- ]?min(e|ing)|web ?bots?|bots)\b|automated (means|access|tools?|systems?|queries|requests|collection|devices?|programs?|software|scripts?)|automatic (means|devices?|tools?|systems?|retrieval)|offline readers?|search\/retrieval|örümcek|kazıma|otomatik (araç|yazılım|sistem|yöntem|program)|automatyczn\w* (narzędzi|pobier|zbier|system)|automatizovan\w*|automatick\w* (nástroj|stahov|sběr|systém)|automat(e|izate) |instrumente automate|automatikus|روبوت|زاحف|برامج آلية|برمجيات آلية|استخراج البيانات|الزحف/i;
const PROHIBIT = /\b(not|no|never|prohibit\w*|forbid\w*|may not|must not|shall not|agree not|without|restrict\w*|unauthori[sz]ed|only through|refrain|illegal|unlawful)\b|olmaksızın|izinsiz|suç|يحظر|لا يجوز|ممنوع|لا يحق|yasak|izin verilmez|edilemez|zabronion\w*|zakázán\w*|nesmí|interzis\w*|tilos|nem szabad/i;
const ENT = { ccedil: 'ç', Ccedil: 'Ç', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', iacute: 'í', eacute: 'é', aacute: 'á', oacute: 'ó', uacute: 'ú', scaron: 'š', zcaron: 'ž', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', hellip: '...' };
const decode = t => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, n) => ENT[n] ?? m);
const COND = /does not respect|do not respect|excessive|unreasonable (load|burden|volume)|overload|rate limit|reasonable (rate|speed|volume)|beyond (our|the) limits|disproportionate/i;
const REUSE = /\b(copy|copies|copying|reproduc\w*|redistribut\w*|republish\w*|commercial use|personal use)\b|without (the )?(prior )?(written )?(permission|consent)|kopyala\w*|kopiow\w*|kopírov\w*|kopír\w*|copia\w*|másol\w*|نسخ|إعادة نشر|بدون إذن/i;
function classify(texts) {
  const lines = texts.flatMap(t => decode(t).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split(/(?<=[.!?؟;])\s+|\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x.length > 20 && x.length < 700));
  const got = { ban: [], conditional: [], reuse: [] };
  // a ban line names automated access AND says it is not allowed; a bare mention ("Robot Vacuum Cleaners") is not a clause
  const ACTION = /\b(scrap(e|es|ing)|crawl(s|ing)?|spider(s|ing)?|harvest(s|ing)?|data[- ]?min(e|ing)|retriev\w*|index(es|ing)?|extract\w*|monitor(s|ing)?|cop(y|ying))\b|kazı|tarama|pobier|stahov|kinyer|استخراج|زحف/i;
  lines.forEach((l, i) => { const head = lines.slice(Math.max(0, i - 12), i).reverse().find(x => /:/.test(x) && PROHIBIT.test(x)); const ctx = l + ' ' + (head || '');
    // a ban names robots, crawlers or scraping AND says what they may not do: a prohibition in the line, an action ("to scrape"),
    // or a prohibiting list heading above; a product line such as "Robots for semiconductor industry" has none of these
    if (BAN.test(l) && (PROHIBIT.test(l) || ACTION.test(l) || (head && PROHIBIT.test(head))) && !/robots\.txt/i.test(l)) (COND.test(l) ? got.conditional : got.ban).push(l); else if (REUSE.test(l) && PROHIBIT.test(ctx)) got.reuse.push(l); });
  const words = lines.join(' ').split(/\s+/).length;
  // a page built by script (or a cookie wall) yields a few words of navigation: that is not "nothing found", it is not read
  if (words < 150 && !got.ban.length) return { class: 'unreadable', verdict: null, words, line: `only ${words} words of text: the terms were not readable here (built by script?), so read them by hand; no verdict can be recorded from this page`, lines: got };
  const cls = got.ban.length ? 'ban' : got.conditional.length ? 'conditional' : got.reuse.length ? 'reuse' : 'none';
  return { class: cls, words, verdict: cls === 'ban' ? 'forbidden' : 'allowed', line: (got[cls] || [])[0] || 'no clause about automated access or reuse found', lines: { ban: got.ban.slice(0, 5), conditional: got.conditional.slice(0, 5), reuse: got.reuse.slice(0, 5) } };
}
// links that usually lead to terms of use, in the languages these searches meet (a privacy or cookie policy is not terms)
const TERMS_LINK = /terms|conditions|condiciones|legal|disclaimer|regulamin|warunki|kullan[ıi]m ko[şs]ullar|[şs]artlar|s[öo]zle[şs]me|podm[íi]nky|podmienky|felt[ée]tel|[áa]szf|termeni|condi[țt]ii|uslov|pravila|agb|nutzungsbedingungen|gesch[äa]ftsbedingungen|شروط|الأحكام|اتفاقية الاستخدام/i;
const NOT_TERMS = /privacy|cookie|gdpr|rodo|kvkk|gizlilik|adatv[ée]delem|ochrana osobn|confidentialitate|الخصوصية/i;
function termsLinks(html, base) {
  const out = [];
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1], text = decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if ((TERMS_LINK.test(text) || TERMS_LINK.test(href)) && !NOT_TERMS.test(text + ' ' + href) && !/^(#|javascript:|mailto:|tel:)/i.test(href)) {
      let abs = href; try { abs = new URL(href, base).href; } catch {}
      if (!out.some(o => o.url === abs)) out.push({ text: text.slice(0, 80), url: abs });
    }
  }
  return out.slice(0, 10);
}
if (cmd === 'terms-links') {
  const f = rest[0]; if (!f) { console.error('usage: terms-links <saved homepage> [base url]'); process.exit(2); }
  out(termsLinks(fs.readFileSync(path.isAbsolute(f) ? f : path.join(ROOT, f), 'utf8'), rest[1] || 'https://example.invalid/'), 0);
}

if (cmd === 'terms-scan') {
  const files = rest.filter(x => !x.startsWith('--')); if (!files.length) { console.error('usage: terms-scan <saved terms page> [more]'); process.exit(2); }
  out(classify(files.map(f => fs.readFileSync(path.isAbsolute(f) ? f : path.join(ROOT, f), 'utf8'))), 0);
}

if (cmd === 'rules') {
  const [hostArg, verdict, line, termsUrl] = rest;
  if (!hostArg || !['allowed', 'forbidden'].includes(verdict) || !line) { console.error('usage: rules <host> allowed|forbidden "<line>" [terms-url] [--class ban|conditional|reuse|none]'); process.exit(2); }
  const host = hostArg.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const ci = rest.indexOf('--class'); const klass = ci > 0 ? rest[ci + 1] : (verdict === 'forbidden' ? 'ban' : null);
  // unreadable terms: the person decides. Record it as allowed only with the class "unread"; the access report then flags the site
  // terms that could not be read decide nothing, and the same answer must hold for every site: they go on the manual-check list
  // terms that could not be read are not a ruling; record what was tried so the access report says so, and fetch nothing more
  if (klass === 'unreadable' || klass === 'unread') {
    const s0 = readSite(host); s0.termsUnread = { line, url: termsUrl && !termsUrl.startsWith('--') ? termsUrl : null, at: now() }; delete s0.terms; writeSite(host, s0);
    console.error('recorded as unread terms (not a ruling): the site stays on the manual-check list and its pages will not be fetched');
    out({ host, termsUnread: s0.termsUnread }, 0);
  }
  if (klass && !['ban', 'conditional', 'reuse', 'none'].includes(klass)) { console.error('--class must be ban, conditional, reuse or none'); process.exit(2); }
  if (klass && (verdict === 'forbidden') !== (klass === 'ban')) { console.error(`a ${klass} clause gives "${klass === 'ban' ? 'forbidden' : 'allowed'}": forbidden is only for a clause that bans automated access; a copyright or no-copy notice is "reuse" and allowed`); process.exit(2); }
  // "no terms page found" needs evidence: the saved homepage, scanned for terms links; a link found means read it first
  if (/no terms page/i.test(line)) {
    const ck = rest.indexOf('--checked'); const hf = ck > 0 ? rest[ck + 1] : null;
    if (!hf) { console.error(`"no terms page found" needs the saved homepage as evidence: add --checked <rawpages/${host}/...html>`); process.exit(2); }
    const links = termsLinks(fs.readFileSync(path.isAbsolute(hf) ? hf : path.join(ROOT, hf), 'utf8'), `https://${host}/`);
    if (links.length && !rest.includes('--none-of-these')) { console.error(`the homepage links what look like terms; read them first (fetch with --purpose rules, then terms-scan), or add --none-of-these if none is terms:\n${links.map(l => `  ${l.text} -> ${l.url}`).join('\n')}`); process.exit(2); }
  }
  // a ruling on a clause quotes it: the line must appear in the saved terms page (--from), and "none" must agree with the scan of that page
  if (!/no terms page/i.test(line)) {
    const fi = rest.indexOf('--from'); const ff = fi > 0 ? rest[fi + 1] : null;
    if (!ff) { console.error('a terms ruling needs the saved terms page: add --from <rawpages/...> (the file fetch.mjs saved when you read the terms)'); process.exit(2); }
    const raw = fs.readFileSync(path.isAbsolute(ff) ? ff : path.join(ROOT, ff), 'utf8');
    const flat = x => decode(x.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().toLowerCase();
    const scan = classify([raw]);
    if (klass && klass !== 'none' && !flat(raw).includes(flat(line))) { console.error(`the quoted line is not in ${ff}: copy the deciding clause from the page (terms-scan prints candidates)`); process.exit(2); }
    if (klass === 'none' && scan.class === 'unreadable') { console.error(`${ff} is not readable as text (${scan.words} words): record it with --class unread, not none`); process.exit(2); }
    if (klass === 'none' && scan.class !== 'none') { console.error(`terms-scan finds a ${scan.class} clause on ${ff}: "${scan.line}"; rule on that clause instead`); process.exit(2); }
    if (klass && klass !== 'none' && scan.class === 'ban' && klass !== 'ban') { console.error(`terms-scan finds a ban on ${ff}: "${scan.line}"; read it, and rule ban unless it is not about automated access`); process.exit(2); }
  }
  const s = readSite(host); s.terms = { verdict, class: klass, line, url: termsUrl && !termsUrl.startsWith('--') ? termsUrl : null, at: now() };
  if (rest.includes('--independent')) s.independent = { at: now(), why: line };
  writeSite(host, s);
  out({ host, terms: s.terms }, 0);
}

if (cmd === 'get') {
  const url = rest[0]; const opt = k => { const i = rest.indexOf('--' + k); return i > 0 ? rest[i + 1] : null; };
  const purpose = opt('purpose') || 'collect';
  if (url && (url.startsWith('file://') || !/^[a-z][a-z0-9+.-]*:\/\//i.test(url))) {
    // a local file: copy, hash, log; robots and terms do not apply
    const p = path.resolve(url.startsWith('file://') ? new URL(url).pathname : url);
    if (!fs.existsSync(p)) { log({ url, verdict: 'not-found', purpose }); out({ ok: false, url, status: 404, verdict: 'not-found', reason: 'no such file' }, 0); }
    const buf = fs.readFileSync(p); const as = opt('as'); const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
    let asHost = 'local'; try { if (as) asHost = new URL(as).host; } catch {}
    const file = keep(opt('save') ? path.join(ROOT, opt('save')) : path.join(ROOT, 'rawpages', 'local', asHost, path.basename(p)), buf);
    log({ url: as || 'file://' + p, final_url: 'file://' + p, status: 200, bytes: buf.length, sha1, verdict: 'ok-local', file, purpose });
    out({ ok: true, url: as || 'file://' + p, status: 200, verdict: 'ok-local', file, bytes: buf.length, sha1 }, 0);
  }
  let u; try { u = new URL(url); } catch { out({ ok: false, url, verdict: 'error', reason: 'not a URL' }, 2); }
  if (!AG.set) console.error(AGENTS_NOTE);
  const host = u.host;
  let s = readSite(host);
  const sister = brandRefusal(host);
  if (sister) { s.sister = sister; writeSite(host, s); log({ url, verdict: 'sister-refused', purpose }); out({ ok: false, url, verdict: 'refused', reason: `same site under another domain: ${sister}; do not fetch it here either (if it is really a different site, record that with: rules ${host} allowed "<why>" --independent)` }, 3); }
  if (s.refused) { log({ url, verdict: 'refused-before', purpose }); out({ ok: false, url, verdict: 'refused', reason: `${host} refused earlier (${s.refused.reason}); do not retry, list it for a manual check` }, 3); }
  if (s.terms && s.terms.verdict === 'forbidden') { log({ url, verdict: 'forbidden', purpose }); out({ ok: false, url, verdict: 'forbidden', reason: `terms forbid automated access: "${s.terms.line}"` }, 3); }
  s = await robotsFor(host, u.protocol);
  if (s.refused) out({ ok: false, url, verdict: 'refused', reason: `${host} refused (${s.refused.reason}); do not retry, list it for a manual check` }, 3);
  if (s.robots.state === 'unreachable') { log({ url, verdict: 'robots-unreachable', purpose }); out({ ok: false, url, verdict: 'robots-unreachable', reason: `robots.txt for ${host} could not be read (${s.robots.detail}); treated as do not fetch` }, 4); }
  const v = s.robots.state === 'read' ? verdictFor(s.robots.groups, u.pathname + (u.search || '')) : { allowed: true, scope: 'no robots.txt' };
  if (!v.allowed) { s.disallowed = { rule: `${v.scope}: ${v.rule}`, count: ((s.disallowed && s.disallowed.count) || 0) + 1, last: url }; writeSite(host, s); log({ url, verdict: 'disallowed', purpose }); out({ ok: false, url, verdict: 'disallowed', reason: `robots.txt ${v.scope}: ${v.rule}` }, 3); }
  if (purpose !== 'rules' && !s.terms) { log({ url, verdict: 'terms-missing', purpose }); out({ ok: false, url, verdict: 'terms-missing', reason: `record the terms verdict for ${host} first: node fetch.mjs <project> rules ${host} allowed|forbidden "<line>" <terms-url>` }, 5); }
  // politeness: crawl-delay (capped) or one second between requests to the same host
  const gap = Math.min(10, v.delay || 1) * 1000; const wait = (s.last_request ? Date.parse(s.last_request) + gap - Date.now() : 0);
  if (wait > 0) await sleep(wait);
  s.last_request = now(); writeSite(host, s);
  let res = await request(url), tries = 1;
  if (res.status === 429) {
    const ra = Math.min(600, +res.retryAfter || 60); if (+res.retryAfter > 600) { log({ url, status: 429, verdict: 'rate-limited', purpose }); out({ ok: false, url, verdict: 'rate-limited', reason: `Retry-After ${res.retryAfter} s is over 10 minutes; come back later` }, 6); }
    await sleep(ra * 1000); res = await request(url); tries++;
    if (res.status === 429) { log({ url, status: 429, verdict: 'rate-limited', purpose }); out({ ok: false, url, verdict: 'rate-limited', reason: 'still 429 after one wait; slow down and come back later' }, 6); }
  }
  const why0 = res.status != null ? refusal(res, url) : null;
  if (!why0 && (res.status == null || res.status >= 500)) { await sleep(5000); res = await request(url); tries++; }
  const why = res.status != null ? refusal(res, url) : null;
  if (why) {
    const file = keep(path.join(ROOT, 'rawpages', host, '_refusal.html'), res.buf || Buffer.from(''));
    const s2 = readSite(host); s2.refused = { at: now(), reason: why, url, file }; writeSite(host, s2);
    log({ url, final_url: res.final_url, status: res.status, bytes: res.buf && res.buf.length, verdict: 'refused', file, purpose });
    out({ ok: false, url, status: res.status, verdict: 'refused', reason: `${why}; ${host} is now marked refused: do not retry by any route, list it for a manual check`, file }, 3);
  }
  if (res.status == null || res.status >= 500) { log({ url, status: res.status, verdict: 'error', purpose }); out({ ok: false, url, status: res.status, verdict: 'error', reason: res.error || `HTTP ${res.status} after ${tries} tries` }, 7); }
  const sha1 = crypto.createHash('sha1').update(res.buf).digest('hex');
  const file = keep(saveName(host, url, opt('save')), res.buf);
  const verdict = res.status >= 400 ? 'not-found' : 'ok';
  log({ url, final_url: res.final_url, status: res.status, bytes: res.buf.length, sha1, verdict, file, purpose });
  out({ ok: res.status < 400, url, final_url: res.final_url, status: res.status, verdict, file, bytes: res.buf.length, sha1 }, 0);
}
