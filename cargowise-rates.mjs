#!/usr/bin/env node
// Fetch an official exchange rate table from the AllRatesToday API and write it as a
// CargoWise One Native XML file (CurrencyExchangeRate) or CSV, ready for import.
// Zero dependencies, Node.js 18+. Run it daily (cron / Task Scheduler) on the
// source's cadence. See README.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildRows, toNativeXml, toCsv } from './lib.mjs';

const API = process.env.ALLRATES_API_BASE || 'https://allratestoday.com/api/v1'; // override for tests only
const HELP = `Usage: cargowise-rates --home <CCY> --quote <home-per-foreign|foreign-per-home> --rate-type <CODE>
                       (--country <CC> | --source <code>) [options]

Table (one of):
  --country CC        customs valuation table of a clearance country, e.g. NL, US, IN, AU
  --source code       central bank or tax authority table, e.g. ecb, hmrc, rba, cbic

Required:
  --home CCY          your CargoWise company's local currency, e.g. AUD
  --quote dir         how your company enters rates:
                        home-per-foreign  1 USD = 1.53 AUD -> 1.53
                        foreign-per-home  1 AUD = 0.65 USD -> 0.65
  --rate-type CODE    CargoWise exchange rate type, max 3 characters, e.g. CUS

Options:
  --date YYYY-MM-DD   the table in force on that date (paid plans); default latest
  --currencies LIST   comma list to keep, e.g. USD,EUR,GBP (default all)
  --side SIDE         import or export, for two-sided tables (CBIC, Thailand, Korea, Iceland, Uganda)
  --company CODE      GlbCompany code (max 3 characters)
  --owner-code CODE   Native Header OwnerCode
  --expiry YYYY-MM-DD ExpiryDate on every rate
  --action ACTION     INSERT, UPDATE, MERGE (default) or DELETE
  --decimals N        decimals to round to (default 6)
  --format FMT        xml (default) or csv
  --out DIR           output folder (default .); "-" writes to stdout

Environment:
  ALLRATES_API_KEY    your API key (https://allratestoday.com/register)`;

const { values: a } = parseArgs({
  options: {
    country: { type: 'string' }, source: { type: 'string' }, date: { type: 'string' },
    home: { type: 'string' }, quote: { type: 'string' }, 'rate-type': { type: 'string' },
    currencies: { type: 'string' }, side: { type: 'string' }, company: { type: 'string' },
    'owner-code': { type: 'string' }, expiry: { type: 'string' }, action: { type: 'string' },
    decimals: { type: 'string' }, format: { type: 'string', default: 'xml' },
    out: { type: 'string', default: '.' }, help: { type: 'boolean', short: 'h' },
  },
});

const fail = (msg) => { console.error(`cargowise-rates: ${msg}`); process.exit(1); };
if (a.help) { console.log(HELP); process.exit(0); }
if (!!a.country === !!a.source) fail('give exactly one of --country or --source (see --help)');
if (a.date && !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) fail('--date must be YYYY-MM-DD');
if (a.side && !['import', 'export'].includes(a.side)) fail('--side must be import or export');
if (!['xml', 'csv'].includes(a.format)) fail('--format must be xml or csv');
const key = process.env.ALLRATES_API_KEY;
if (!key) fail('set ALLRATES_API_KEY (free key: https://allratestoday.com/register)');

const path = a.country
  ? `customs/${encodeURIComponent(a.country.toUpperCase())}`
  : `central-bank/${encodeURIComponent(a.source.toLowerCase())}`;
const url = `${API}/${path}/${a.date || 'latest'}`;

const res = await fetch(url, {
  headers: { authorization: `Bearer ${key}`, accept: 'application/json', 'user-agent': 'cargowise-official-exchange-rates/1.0' },
});
const text = await res.text();
if (!res.ok) fail(`${url} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
const body = JSON.parse(text);

try {
  const rows = buildRows(body, {
    home: a.home, quote: a.quote, side: a.side || '',
    currencies: new Set((a.currencies || '').toUpperCase().split(',').map((s) => s.trim()).filter(Boolean)),
    decimals: a.decimals === undefined ? 6 : Number(a.decimals),
  });
  if (rows.skipped.length) console.error(`skipped (rounds to 0 at ${a.decimals ?? 6} decimals, raise --decimals): ${rows.skipped.join(' ')}`);
  if (!rows.length) fail(`no ${a.home} rates in ${body.bank} ${body.rate_date} (check --home, --currencies, --side)`);
  const opt = { rateType: a['rate-type'], company: a.company, ownerCode: a['owner-code'], expiry: a.expiry, action: a.action };
  const doc = a.format === 'csv' ? toCsv(rows, opt) : toNativeXml(rows, opt);
  if (a.out === '-') { process.stdout.write(doc); }
  else {
    mkdirSync(a.out, { recursive: true });
    const file = join(a.out, `${body.bank}-${body.rate_date}-${a['rate-type'].toUpperCase()}${a.side ? '-' + a.side : ''}.${a.format}`);
    writeFileSync(file, doc);
    console.error(`${body.bank} ${body.rate_date}: ${rows.length} rates -> ${file}`);
  }
} catch (e) { fail(e.message); }
