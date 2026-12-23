"""Run with the GeoNames cities1000.zip path to regenerate offline rankings."""
import json, sys, zipfile, hashlib
from pathlib import Path

def key(country, lat, lon):
    return country, float(lat), float(lon)

pop = {}
with zipfile.ZipFile(sys.argv[1]).open('cities1000.txt') as stream:
    for row in stream:
        fields = row.decode().split('\t')
        pop[key(fields[8],fields[4],fields[5])] = int(fields[14] or 0)
raw = Path('node_modules/cities.json/cities.json').read_bytes()
cities = json.loads(raw)
values = [pop.get(key(c['country'], c['lat'], c['lng']),0) for c in cities]
print(sum(bool(x) for x in values),len(cities))
Path('assets/population.json').write_text(json.dumps(dict(source=hashlib.sha256(raw).hexdigest(),values=values),separators=(',',':')))
