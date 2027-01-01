# CargoWise official & customs exchange rates

Load **official exchange rates** into **CargoWise One**: customs valuation rates for 66 clearance countries, central bank reference rates from 141 central banks, and tax and customs authority tables. Rates come from the [AllRatesToday API](https://allratestoday.com/customs-exchange-rate-api/) and are written as CargoWise **Native XML** (`CurrencyExchangeRate`) or CSV, under the exchange rate type you choose.

Use it for:

- a **customs rate type** that holds the clearance country's official table, for duty and declarations;
- billing debtors whose contracts name an official rate (central bank, tax authority);
- keeping rates filled in ahead of time, so job charges and auto-charge lines don't stop on a blank or zero rate.

> **Status: a reference implementation, not certified by WiseTech.** The XML follows a public, third-party copy of the CargoWise One eAdapter schemas ([shippool/CargoWiseOne-Schema](https://github.com/shippool/CargoWiseOne-Schema), last updated 2020-01-13), not WiseTech's own documentation. Every file this tool writes validates against that copy (see [Tests](#tests)). It has not been imported into a live CargoWise system by us. Test it in your training or test environment first, and check with your CargoWise partner or WiseTech support that your licence and setup accept inbound exchange rate messages.

## Quick start

Node.js 18 or later, no dependencies.

```bash
git clone https://github.com/AllRates-Today/cargowise-official-exchange-rates
cd cargowise-official-exchange-rates
export ALLRATES_API_KEY=your_key          # free key: https://allratestoday.com/register

# Australian company, Australian Border Force customs rates, rate type CUS
./cargowise-rates.mjs --country AU --home AUD --quote home-per-foreign --rate-type CUS --out ./outbox
# abf 2026-11-25: 28 rates -> outbox/abf-2026-11-25-CUS.xml
```

## Options

| Option | Meaning |
|---|---|
| `--country CC` | Customs valuation table of a clearance country (`AU`, `US`, `NL`, `IN`, ...). [All 66 countries](https://allratestoday.com/api/v1/customs). |
| `--source code` | A central bank or tax authority table instead (`ecb`, `rba`, `hmrc`, `cbic`, ...). [All sources](https://allratestoday.com/central-bank-rates-api/institutions/). |
| `--home CCY` | **Required.** Your CargoWise company's local currency. Every rate is written against it, whichever way the authority prints its table. |
| `--quote dir` | **Required.** How your company enters rates: `home-per-foreign` (1 USD = 1.509 AUD → `1.509`) or `foreign-per-home` (1 AUD = 0.663 USD → `0.663`). Check an existing rate in your system before the first import; there is no default on purpose. |
| `--rate-type CODE` | **Required.** CargoWise exchange rate type, at most 3 characters (`ExRateType`), e.g. `CUS`. |
| `--date YYYY-MM-DD` | The table in force on that date (paid plans). Default: the latest table. |
| `--currencies LIST` | Comma list to keep, e.g. `USD,EUR,CNY`. Default: all. |
| `--side import\|export` | For two-sided tables (India CBIC, Thailand, Korea, Iceland, Uganda): load each side into its own rate type. Default: one row per currency, import side first. |
| `--company CODE` | `GlbCompany/Code` (max 3 characters), for multi-company setups. |
| `--owner-code CODE` | `Header/OwnerCode`. |
| `--expiry YYYY-MM-DD` | `ExpiryDate` on every rate, if your setup uses one. |
| `--action` | `MERGE` (default), `INSERT`, `UPDATE` or `DELETE`. |
| `--decimals N` | Rounding (default 6). A rate that rounds to 0 is skipped and named on stderr, never sent as 0. |
| `--format xml\|csv` | Native XML (default) or CSV (`rate_type,currency,rate,start_date,expiry_date`). |
| `--out DIR` | Output folder (default `.`); `-` writes to stdout. |

`StartDate` is always the authority's own table date (`rate_date` in the API response), not the day you ran the tool.

## What a file looks like

```xml
<?xml version="1.0" encoding="utf-8"?>
<Native xmlns="http://www.cargowise.com/Schemas/Native/2011/11" version="2.0">
  <Header>
  </Header>
  <Body>
    <CurrencyExchangeRate version="2.0">
      <RefExchangeRate Action="MERGE">
        <ExRateType>CUS</ExRateType>
        <StartDate>2026-11-20T00:00:00</StartDate>
        <SellRate>94.1</SellRate>
        <RefCurrency><Code>USD</Code></RefCurrency>
        <GlbCompany><Code>IN1</Code></GlbCompany>
      </RefExchangeRate>
    </CurrencyExchangeRate>
    <!-- one CurrencyExchangeRate per currency -->
  </Body>
</Native>
```

The schema copy has a single `SellRate` field per rate. If your setup uses separate buy and sell rate types, run the tool once per rate type.

## Getting the file into CargoWise

How inbound messages reach CargoWise depends on your setup, and WiseTech's eAdaptor documentation is only available to customers and partners. The usual routes:

1. **eAdaptor inbound.** Your CargoWise partner or IT team points an inbound eAdaptor channel at the folder or endpoint where this tool writes its files.
2. **A file-based integration** your partner already runs (SFTP or a monitored folder): write `--out` to that folder.
3. **Manual import or a rate file**, using `--format csv`, if your setup imports rate files.

Start with one currency (`--currencies USD`) and one rate type in a test environment, then check the rate on the exchange rate screen before switching on the schedule.

## Scheduling

Run it on the table's cadence, after the authority publishes. Customs tables change daily (Australia, Canada, South Africa), weekly (US CBP), fortnightly (India, New Zealand) or monthly (EU countries, UK HMRC, China). The API's `/api/v1/customs` list shows each country's cadence. Running more often is harmless: the same table is merged again.

Linux or macOS (cron, every weekday at 07:00):

```cron
0 7 * * 1-5  cd /opt/cargowise-official-exchange-rates && ALLRATES_API_KEY=your_key ./cargowise-rates.mjs --country AU --home AUD --quote home-per-foreign --rate-type CUS --out /data/eadaptor/inbound >> /var/log/cargowise-rates.log 2>&1
```

Windows (Task Scheduler), with the key in a user or system environment variable:

```bat
schtasks /Create /TN "CargoWise customs rates" /SC WEEKLY /D MON,TUE,WED,THU,FRI /ST 07:00 ^
  /TR "node C:\cargowise-official-exchange-rates\cargowise-rates.mjs --country AU --home AUD --quote home-per-foreign --rate-type CUS --out D:\eAdaptor\Inbound"
```

The tool exits with status 1 and a message on stderr when something is wrong (bad key, unknown country, no rates for your home currency), so a scheduler or monitoring tool can alert on it.

## Tests

```bash
npm test                                    # unit tests on trimmed live API responses (node:test)
./cargowise-rates.mjs ... --out /tmp/cw     # write real files
python3 test/validate_xsd.py /tmp/cw/*.xml  # validate against the schema copy (needs lxml)
```

`validate_xsd.py` downloads `Native.xsd`, `NativeCurrencyExchangeRate.xsd` and `UniversalCommon.xsd` from the schema copy. It checks the `Native` envelope and every `CurrencyExchangeRate` element. Full live tables from German customs (118 currencies), India CBIC (22 currencies, both sides) and Australian Border Force (28 currencies) pass.

## Need a different route?

If your CargoWise setup takes rates another way, [tell us your clearance countries and how your instance receives rates](https://allratestoday.com/contact?tab=business&topic=tax_authority_data), and we will help set up the feed. Background: [CargoWise integration guide](https://allratestoday.com/docs/integrations/cargowise/).

## 🔗 Links

- **Website:** [allratestoday.com](https://allratestoday.com)
- [Customs Exchange Rate API](https://allratestoday.com/customs-exchange-rate-api/)
- [CargoWise integration guide](https://allratestoday.com/docs/integrations/cargowise/)
- [Central Bank Exchange Rate API](https://allratestoday.com/central-bank-rates-api/)
- [SAP package: sap-official-exchange-rates](https://github.com/AllRates-Today/sap-official-exchange-rates)
- [Register (Free)](https://allratestoday.com/register)
- [GitHub](https://github.com/AllRates-Today/cargowise-official-exchange-rates)

## 📜 License

MIT

<sub>AllRatesToday is a trading name of ALLRATESTODAY LIMITED, registered in England and Wales, company number 17660007.</sub>
