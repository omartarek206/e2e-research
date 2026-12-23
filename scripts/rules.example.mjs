// Domain rules for build.mjs. A worked example: renting a small office from Arabic and English listing sites, with
// made-up area names and figures. Copy it to <project>/rules.mjs and adapt every part to the domain.
// Every exported function is called by the engine; keep the names, change the bodies.
const num = v => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
const norm = s => (s || '').toString().trim();
const AR = s => (s || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const toks = s => new Set(AR(s).toLowerCase().split(/[^a-z0-9؀-ۿ]+/).filter(w => w.length > 1));
const jac = (A, B) => { if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };
const ln = s => (s || '').toLowerCase().replace(/[^a-z؀-ۿ]/g, '').slice(0, 12);

// floor "family": the coarse bucket that must agree for two records to be one unit
const fam = f => /basement|ground|duplex|villa/i.test(f || '') ? 'low' : /roof|penthouse/i.test(f || '') ? 'roof' : f ? 'up' : 'any';
const typeFam = t => /duplex|villa/i.test(t || '') ? 'house' : /basement/i.test(t || '') ? 'base' : /ground/i.test(t || '') ? 'ground' : /roof|penthouse/i.test(t || '') ? 'roof' : 'flat';
const areaFam = a => (a || '').split(/[ (]/)[0];
const numbered = a => /^(North|South) \d+$/.test(a || '');
const prices = r => new Set([r.rent, r.rent_home, r.rent_office].filter(Boolean));

export default {
  name: 'Office search',
  title: 'Office Research',
  slug: 'office-research',
  unitNoun: 'units',
  lede: 'Ranked by fit for a small team office.',
  how: 'Fit is out of 100: office use 20, price 20, size 10, layout 15, entrance and garden 10, parking 5, condition 10, team feedback 10.',
  mergeHow: 'Copies of one unit are merged into one row when they share a listing id or a contact number, or when the area, size, floor and a price match and the lister or the wording also match. A merge never joins different numbered sub-areas, floor families, sizes more than 5% apart or prices more than 40% apart. Open a row to see every copy and why it was merged. Office use is read from listing text by keyword rules, so check the listing before acting.',
  overridable: ['office_use', 'area', 'type'],

  // the action list (outreach.mjs): message in the person's own language and wording rules; one message per contact card
  outreach: {
    top: 12, cc: '44',   // country code added to local numbers in the WhatsApp links
    facts: u => [u.area, u.m2 && `${u.m2} m²`, u.rent && `${u.rent.toLocaleString('en-US')} / month`, u.baths && `${u.baths} baths`].filter(Boolean),
    // the person's own greeting and closing, copied character for character; the build fails if a message drifts from them
    phrases: { open: 'Hello,', close: 'Thank you.' },
    message: card => ['Hello,',
      `We are looking for an office and saw ${card.units.length > 1 ? 'these listings' : 'this listing'} of yours:`,
      ...card.units.map((u, i) => `${card.units.length > 1 ? (i + 1) + '. ' : ''}${u.title} (${u.m2 || '?'} m², ${u.rent ? u.rent.toLocaleString('en-US') + ' per month' : 'price?'})`),
      'Is it still available, and how many bathrooms does it have?',
      'When could we come and see it?',
      'Thank you.'].join('\n'),
    exclude: u => !!(u.team && u.team.unavailable),
  },

  // bring every record to one shape; numbers as numbers, categorical fields trimmed with a default
  normalize(r) {
    return { ...r,
      m2: num(r.m2), garden_m2: num(r.garden_m2), rent: num(r.rent), rent_home: num(r.rent_home), rent_office: num(r.rent_office),
      baths: num(r.baths), bedrooms: num(r.bedrooms), photos: num(r.photos),
      area: norm(r.area) || 'Unknown', type: norm(r.type) || 'other', office_use: norm(r.office_use) || 'not stated',
      _t: toks(r.title), _l: ln(r.lister),
    };
  },

  // fixes before comparison: boilerplate downgrade, area inference; print counts so regexes can be sanity-checked
  prepare(recs) {
    const BOILER = /(administrative,? medical,? residential|residential (or|and) commercial purposes|لدينا إداري|لدينا اداري|إداري و طبي|اداري و طبي|administrative, medical|commercial facilities)/i;
    const WORD = /(إداري|اداري|ادارى|إدارى|admin|office|compan|شركات|مقر)/i;
    let n = 0;
    for (const r of recs) if (/^office/.test(r.office_use) && BOILER.test(r.office_quote || '') && !WORD.test(r.title || '')) { r.office_use = 'not stated'; r.notes = ((r.notes || '') + ' Office wording was agency boilerplate.').trim(); n++; }
    console.error('boilerplate downgraded', n);
    return recs;
  },

  // sites that share ids collapse to one key
  idKey: r => (r.source === 'site-a' || r.source === 'site-b' ? 'ab' : r.source) + ':' + r.source_id,
  // only compare records in the same partition; null means "never compare pairwise"
  partition: r => /^(Unknown|Old Town \(other\))$/.test(r.area) ? null : areaFam(r.area),
  // what a merged group must keep consistent: sets that may hold one value, ranges with a tolerance
  guard: r => ({ sets: { subarea: new Set(numbered(r.area) ? [r.area] : []), floor: new Set(fam(r.floor) === 'any' ? [] : [fam(r.floor)]) },
                 ranges: { m2: r.m2 ? [r.m2, r.m2, 0.05] : null, rent: r.rent ? [r.rent, r.rent, 0.4] : null } }),

  // is this pair the same unit? return the reason, or null
  same(a, b) {
    const areaOk = a.area === b.area || (areaFam(a.area) === areaFam(b.area) && (/unspecified/i.test(a.area) || /unspecified/i.test(b.area)));
    const near = a.m2 && b.m2 && Math.abs(a.m2 - b.m2) / Math.max(a.m2, b.m2) <= 0.03;
    const fa = fam(a.floor), fb = fam(b.floor);
    const floorOk = (fa === 'any' || fb === 'any') ? typeFam(a.type) === typeFam(b.type) : fa === fb;
    if (!(areaOk && near && floorOk)) return null;
    const sim = jac(a._t, b._t), sameLister = a._l && a._l === b._l;
    const sharePrice = [...prices(a)].some(x => prices(b).has(x));
    const broad = !(numbered(a.area) && numbered(b.area));
    if (sharePrice && (broad ? (sameLister || sim >= 0.55) : (a.type === b.type || sameLister || sim >= 0.35))) return sameLister ? 'same lister, size and price' : 'same area, size and price';
    if (sameLister && sim >= 0.75) return 'same lister re-posted at another price';
    return null;
  },

  // after the group is collapsed into one unit
  finish(p, g) {
    p.rent = Math.min(...g.map(r => r.rent_office || r.rent).filter(Boolean)) || p.rent_office || p.rent;
    const ps = [...new Set(g.map(r => r.rent_office || r.rent).filter(Boolean))].sort((a, b) => a - b);
    p.price_note = ps.length > 1 ? 'Copies ask ' + ps.map(x => x.toLocaleString('en-US')).join(' / ') : null;
  },

  // factors 0..1 and their weights; the engine turns them into the 0..100 score and keeps the breakdown
  score(u) {
    const f = {};
    f.office = { 'office only': 1, 'office or home': 0.8, 'office on residential contract': 0.5, 'contradictory': 0.45, 'not stated': 0.2, 'residential only': 0 }[u.office_use] ?? 0.2;
    f.price = u.rent == null ? 0.3 : u.rent <= 20000 ? 1 : u.rent <= 22500 ? 0.8 : u.rent <= 25000 ? 0.55 : u.rent <= 27500 ? 0.3 : u.rent <= 30000 ? 0.1 : 0;
    f.size = u.m2 == null ? 0.4 : (u.m2 >= 180 && u.m2 <= 240) ? 1 : (u.m2 >= 160) && u.m2 < 180 ? 0.85 : (u.m2 > 240 && u.m2 <= 280) ? 0.7 : (u.m2 >= 140 && u.m2 < 160) ? 0.55 : u.m2 > 280 ? 0.4 : 0.2;
    f.layout = Math.min(1, (u.baths == null ? 0.4 : u.baths >= 3 ? 0.8 : u.baths === 2 ? 0.55 : 0.2) + (/open|reception|5-piece|4-piece/i.test((u.reception || '') + ' ' + (u.notes || '')) ? 0.15 : 0));
    f.access = Math.min(1, (u.private_entrance ? 0.5 : 0) + ((u.entrances || 0) >= 2 ? 0.2 : 0) + (u.garden ? 0.3 : 0) + (/ground|basement|duplex|villa/i.test((u.floor || '') + ' ' + u.type) ? 0.1 : 0));
    f.park = /garage|covered/i.test(u.parking || '') ? 1 : u.parking ? 0.6 : 0;
    let c = 0.5;
    if (/ultra|extra/i.test(u.finishing || '')) c += 0.15; else if (/super/i.test(u.finishing || '')) c += 0.1;
    if (u.internet) c += 0.1; if (u.detail_fetched === false) c -= 0.15;
    if ((u.photos || 0) >= 8) c += 0.05; else if ((u.photos || 0) <= 2) c -= 0.1;
    if (/archive|contradict|tenant until|old ad|stale/i.test(u.notes || '')) c -= 0.15;
    if (u.owner_direct) c += 0.1;
    f.cond = Math.max(0, Math.min(1, c));
    f.team = u.team && u.team.score != null ? u.team.score : 0.5;
    return { factors: f, weights: { office: 20, price: 20, size: 10, layout: 15, access: 10, park: 5, cond: 10, team: 10 } };
  },

  // the "ready" preset the page's main button applies: a list of column filters
  ready: { office_use: ['office only', 'office or home', 'office on residential contract'], rent: { max: 27500 }, m2: { min: 140, max: 280 } },

  // columns: kind num | cat | multi; `show` false keeps it as a filter only. `fmt` names a renderer in page.html.
  columns: [
    { field: 'rank', label: '#', kind: 'num', fmt: 'rank' },
    { field: 'score', label: 'Fit', kind: 'num', fmt: 'score' },
    { field: 'area', label: 'Area', kind: 'cat', fmt: 'main', sub: 'area_detail' },
    { field: 'type', label: 'Type', kind: 'cat' },
    { field: 'floor', label: 'Floor', kind: 'cat' },
    { field: 'm2', label: 'm²', kind: 'num', fmt: 'num', sub: 'garden_m2', subLabel: '+{v} garden' },
    { field: 'rent', label: 'Rent', kind: 'num', fmt: 'num', sub: 'rent_home', subLabel: '{v} home' },
    { field: 'office_use', label: 'Office use', kind: 'cat', fmt: 'tag', good: ['office only', 'office or home'], warn: ['office on residential contract', 'contradictory'], bad: ['residential only'] },
    { field: 'baths', label: 'Baths', kind: 'num' },
    { field: 'private_entrance', label: 'Own entrance', kind: 'cat', fmt: 'yes' },
    { field: 'garden', label: 'Garden', kind: 'cat', fmt: 'yes' },
    { field: 'parking', label: 'Parking', kind: 'cat' },
    { field: 'copies', label: 'Copies', kind: 'num', fmt: 'copies' },
    { field: 'phones', label: 'Number', kind: 'multi', fmt: 'phones', show: false },
    { field: 'lister', label: 'Lister', kind: 'cat', fmt: 'lister' },
    { field: 'team', label: 'Team', kind: 'cat', fmt: 'team' },
    { field: 'status', label: 'Status', kind: 'cat', fmt: 'status' },
    { field: 'sources', label: 'Sites', kind: 'multi', fmt: 'sources' },
    { field: 'listed_date', label: 'Listed', kind: 'cat', fmt: 'month', show: false },
  ],
  // the detail panel under a row: groups of fields with a heading
  detail: [
    { heading: 'Office wording', fields: ['office_quote'] },
    { heading: 'Layout', fields: ['bedrooms', 'baths', 'reception', 'elevator', 'acs', 'finishing', 'furnished', 'internet'] },
    { heading: 'Price and terms', fields: ['deposit_terms', 'rent_home', 'rent_office', 'price_note'] },
    { heading: 'Notes', fields: ['notes', 'change_note'] },
  ],
};
