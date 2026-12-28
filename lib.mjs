// AllRatesToday table response -> CargoWise One Native XML (CurrencyExchangeRate).
//
// Element names, nesting, namespace and lengths follow NativeCurrencyExchangeRate.xsd
// and Native.xsd from a public third-party copy of the CargoWise One eAdapter schemas
// (github.com/shippool/CargoWiseOne-Schema, last updated 2020-01-13). That copy is not
// published by WiseTech. Check it against the schemas of your own CargoWise release.
//
// Pure functions only, so they can be tested without network access.

export const NATIVE_NS = 'http://www.cargowise.com/Schemas/Native/2011/11';

// Two-sided tables (CBIC, Thai Customs, Korea Customs, Iceland, URA) carry import
// and export rows for the same currency. One CargoWise rate type takes one side:
// opt.side picks it; otherwise the API's own preference applies (import first).
const TYPE_PREF = ['reference', 'mid', 'indicative', 'import', 'buy', 'sell', 'export'];
const rank = (t) => { const i = TYPE_PREF.indexOf(t); return i < 0 ? 99 : i; };

/**
 * Table rows -> [{ currency, rate, startDate }] in the company's local currency.
 *
 * opt.home       company local currency, e.g. AUD (required)
 * opt.quote      'home-per-foreign' (1 USD = 1.53 AUD -> 1.53) or
 *                'foreign-per-home' (1 AUD = 0.65 USD -> 0.65) (required)
 * opt.currencies Set of currency codes to keep (empty = all)
 * opt.side       'import' | 'export' | '' (two-sided tables)
 * opt.decimals   decimals to round to (default 6)
 */
export function buildRows(body, opt) {
  const home = String(opt.home || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(home)) throw new Error('home currency (--home) must be a 3-letter code');
  if (!['home-per-foreign', 'foreign-per-home'].includes(opt.quote)) {
    throw new Error("--quote must be 'home-per-foreign' or 'foreign-per-home' (check how your CargoWise company enters rates)");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body?.rate_date || '')) throw new Error('response has no rate_date');
  const decimals = opt.decimals ?? 6;
  const keep = opt.currencies || new Set();

  let rates = (body.rates || []).filter((r) => !opt.side || r.type === opt.side);
  rates = [...rates].sort((a, b) => rank(a.type) - rank(b.type));

  // Every row as "1 foreign = x home", whichever way the authority printed it.
  const homePerForeign = new Map();
  for (const r of rates) {
    const v = Number(r.value);
    if (!(v > 0)) continue;
    let foreign, x;
    if (r.quote === home && r.base !== home) { foreign = r.base; x = v; }
    else if (r.base === home && r.quote !== home) { foreign = r.quote; x = 1 / v; }
    else continue; // a cross pair that does not involve the home currency
    if (keep.size && !keep.has(foreign)) continue;
    if (!homePerForeign.has(foreign)) homePerForeign.set(foreign, x); // first = preferred side
  }

  const round = (n) => Number(n.toFixed(decimals));
  const all = [...homePerForeign]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, x]) => ({
      currency,
      rate: round(opt.quote === 'home-per-foreign' ? x : 1 / x),
      startDate: body.rate_date,
    }));
  // A rate rounded away to 0 needs more --decimals; never send 0 to CargoWise.
  const rows = all.filter((r) => r.rate > 0);
  rows.skipped = all.filter((r) => !(r.rate > 0)).map((r) => r.currency);
  return rows;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Plain decimal notation: xs:decimal does not accept 1e-7.
const dec = (n) => {
  const s = String(n);
  return /e/i.test(s) ? n.toFixed(12).replace(/0+$/, '').replace(/\.$/, '') : s;
};

/**
 * Rows -> one Native XML document with one CurrencyExchangeRate per currency.
 *
 * opt.rateType   CargoWise exchange rate type, max 3 characters (required)
 * opt.company    GlbCompany code, max 3 characters (optional)
 * opt.ownerCode  Header/OwnerCode (optional)
 * opt.expiry     ExpiryDate, YYYY-MM-DD (optional)
 * opt.action     INSERT | UPDATE | MERGE | DELETE (default MERGE)
 */
export function toNativeXml(rows, opt) {
  const rateType = String(opt.rateType || '').toUpperCase();
  if (!/^[A-Z0-9]{1,3}$/.test(rateType)) throw new Error('--rate-type must be 1 to 3 letters or digits (ExRateType is max 3)');
  const company = opt.company ? String(opt.company).toUpperCase() : '';
  if (company && company.length > 3) throw new Error('--company must be at most 3 characters (GlbCompany/Code)');
  const action = (opt.action || 'MERGE').toUpperCase();
  if (!['INSERT', 'UPDATE', 'MERGE', 'DELETE'].includes(action)) throw new Error('--action must be INSERT, UPDATE, MERGE or DELETE');
  if (opt.expiry && !/^\d{4}-\d{2}-\d{2}$/.test(opt.expiry)) throw new Error('--expiry must be YYYY-MM-DD');
  if (!rows.length) throw new Error('no rates to write');

  const out = ['<?xml version="1.0" encoding="utf-8"?>', `<Native xmlns="${NATIVE_NS}" version="2.0">`, '  <Header>'];
  if (opt.ownerCode) out.push(`    <OwnerCode>${esc(opt.ownerCode)}</OwnerCode>`);
  out.push('  </Header>', '  <Body>');
  for (const r of rows) {
    out.push(
      '    <CurrencyExchangeRate version="2.0">',
      `      <RefExchangeRate Action="${action}">`,
      `        <ExRateType>${esc(rateType)}</ExRateType>`,
      `        <StartDate>${r.startDate}T00:00:00</StartDate>`,
    );
    if (opt.expiry) out.push(`        <ExpiryDate>${opt.expiry}T23:59:59</ExpiryDate>`);
    out.push(
      `        <SellRate>${dec(r.rate)}</SellRate>`,
      `        <RefCurrency><Code>${esc(r.currency)}</Code></RefCurrency>`,
    );
    if (company) out.push(`        <GlbCompany><Code>${esc(company)}</Code></GlbCompany>`);
    out.push('      </RefExchangeRate>', '    </CurrencyExchangeRate>');
  }
  out.push('  </Body>', '</Native>', '');
  return out.join('\n');
}

/** Rows -> CSV for setups that import rate files instead of XML. */
export function toCsv(rows, opt) {
  const lines = ['rate_type,currency,rate,start_date,expiry_date'];
  for (const r of rows) {
    lines.push([String(opt.rateType || '').toUpperCase(), r.currency, dec(r.rate), r.startDate, opt.expiry || ''].join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
