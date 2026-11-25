// node --test   (fixtures are trimmed copies of live API responses from 2026-11-25)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRows, toNativeXml, toCsv } from '../lib.mjs';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));
const zoll = fx('zollde'); // German customs: units per 1 EUR, monthly
const cbic = fx('cbic');   // Indian customs: INR per 1 unit, import + export sides

test('EUR company, home-per-foreign: Zoll table inverted to EUR per 1 USD', () => {
  const rows = buildRows(zoll, { home: 'EUR', quote: 'home-per-foreign' });
  assert.deepEqual(rows.map((r) => r.currency), ['CHF', 'GBP', 'JPY', 'USD']);
  const usd = rows.find((r) => r.currency === 'USD');
  assert.equal(usd.rate, 0.890155); // 1 / 1.1234
  assert.equal(usd.startDate, '2026-11-01');
});

test('EUR company, foreign-per-home: Zoll table kept as printed', () => {
  const rows = buildRows(zoll, { home: 'EUR', quote: 'foreign-per-home', currencies: new Set(['JPY']) });
  assert.deepEqual([...rows], [{ currency: 'JPY', rate: 177.36, startDate: '2026-11-01' }]);
});

test('two-sided table: import side by default, export on request, one row per currency', () => {
  const imp = buildRows(cbic, { home: 'INR', quote: 'home-per-foreign' });
  assert.equal(imp.length, 4);
  assert.equal(imp.find((r) => r.currency === 'USD').rate, 94.1);
  const exp = buildRows(cbic, { home: 'INR', quote: 'home-per-foreign', side: 'export' });
  assert.equal(exp.find((r) => r.currency === 'USD').rate, 92.4);
});

test('a home currency the table does not quote gives no rows', () => {
  assert.deepEqual([...buildRows(cbic, { home: 'AUD', quote: 'home-per-foreign' })], []);
});

test('missing --home or --quote is an error, never a silent guess', () => {
  assert.throws(() => buildRows(zoll, { quote: 'home-per-foreign' }), /home currency/);
  assert.throws(() => buildRows(zoll, { home: 'EUR' }), /--quote/);
});

test('Native XML: one CurrencyExchangeRate per currency with the schema field names', () => {
  const rows = buildRows(cbic, { home: 'INR', quote: 'home-per-foreign', currencies: new Set(['USD', 'JPY']) });
  const xml = toNativeXml(rows, { rateType: 'cus', company: 'IN1', ownerCode: 'MYFWDR', expiry: '2026-12-04' });
  assert.match(xml, /^<\?xml version="1.0" encoding="utf-8"\?>\n<Native xmlns="http:\/\/www.cargowise.com\/Schemas\/Native\/2011\/11" version="2.0">/);
  assert.equal(xml.match(/<CurrencyExchangeRate /g).length, 2);
  assert.match(xml, /<OwnerCode>MYFWDR<\/OwnerCode>/);
  assert.match(xml, /<RefExchangeRate Action="MERGE">\s*<ExRateType>CUS<\/ExRateType>\s*<StartDate>2026-11-20T00:00:00<\/StartDate>\s*<ExpiryDate>2026-12-04T23:59:59<\/ExpiryDate>\s*<SellRate>0.593<\/SellRate>\s*<RefCurrency><Code>JPY<\/Code><\/RefCurrency>\s*<GlbCompany><Code>IN1<\/Code><\/GlbCompany>/);
});

test('Native XML: schema length limits are enforced', () => {
  const rows = [{ currency: 'USD', rate: 1.5, startDate: '2026-11-01' }];
  assert.throws(() => toNativeXml(rows, { rateType: 'CUST' }), /max 3/);
  assert.throws(() => toNativeXml(rows, { rateType: 'CUS', company: 'ABCD' }), /at most 3/);
  assert.throws(() => toNativeXml([], { rateType: 'CUS' }), /no rates/);
});

test('tiny rates are written in plain decimal notation (xs:decimal has no exponent)', () => {
  const xml = toNativeXml([{ currency: 'IRR', rate: 2.4e-7, startDate: '2026-11-01' }], { rateType: 'CUS' });
  assert.match(xml, /<SellRate>0.00000024<\/SellRate>/);
});

test('CSV output', () => {
  const rows = buildRows(zoll, { home: 'EUR', quote: 'foreign-per-home', currencies: new Set(['USD']) });
  assert.equal(toCsv(rows, { rateType: 'CUS' }), 'rate_type,currency,rate,start_date,expiry_date\r\nCUS,USD,1.1234,2026-11-01,\r\n');
});

test('rates that round to 0 are skipped and reported, never sent as 0', () => {
  const body = { rate_date: '2026-11-01', rates: [{ base: 'EUR', quote: 'IRR', value: 48000000 }, { base: 'EUR', quote: 'USD', value: 1.1 }] };
  const rows = buildRows(body, { home: 'EUR', quote: 'home-per-foreign' });
  assert.deepEqual(rows.map((r) => r.currency), ['USD']);
  assert.deepEqual(rows.skipped, ['IRR']);
  assert.equal(buildRows(body, { home: 'EUR', quote: 'home-per-foreign', decimals: 12 }).length, 2);
});
