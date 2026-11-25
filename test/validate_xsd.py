"""Validate generated Native XML against the third-party CargoWise One schema copy.

    python3 test/validate_xsd.py file.xml [file.xml ...]

Downloads Native.xsd, NativeCurrencyExchangeRate.xsd and UniversalCommon.xsd from
github.com/shippool/CargoWiseOne-Schema into test/.schema (not committed). Needs lxml.
Native/Body is xs:any with processContents="skip", so each CurrencyExchangeRate
element is validated on its own against NativeCurrencyExchangeRate.xsd.
"""
import pathlib
import sys
import urllib.request

from lxml import etree

RAW = "https://raw.githubusercontent.com/shippool/CargoWiseOne-Schema/master/"
FILES = ["Native.xsd", "NativeCurrencyExchangeRate.xsd", "UniversalCommon.xsd"]
NS = "{http://www.cargowise.com/Schemas/Native/2011/11}"

cache = pathlib.Path(__file__).parent / ".schema"
cache.mkdir(exist_ok=True)
for f in FILES:
    p = cache / f
    if not p.exists():
        p.write_bytes(urllib.request.urlopen(RAW + f, timeout=30).read())

native = etree.XMLSchema(etree.parse(str(cache / "Native.xsd")))
rate = etree.XMLSchema(etree.parse(str(cache / "NativeCurrencyExchangeRate.xsd")))

bad = 0
for name in sys.argv[1:]:
    doc = etree.parse(name)
    if not native.validate(doc):
        bad += 1
        print(f"{name}: Native envelope INVALID: {native.error_log}")
    items = doc.getroot().findall(f"{NS}Body/{NS}CurrencyExchangeRate")
    for i, el in enumerate(items):
        if not rate.validate(etree.ElementTree(el)):
            bad += 1
            print(f"{name}: CurrencyExchangeRate #{i + 1} INVALID: {rate.error_log}")
    print(f"{name}: {len(items)} CurrencyExchangeRate elements checked")
sys.exit(1 if bad else 0)
