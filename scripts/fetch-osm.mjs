// Downloads the OpenStreetMap data the map is built from. Run: node scripts/fetch-osm.mjs
import { writeFile, mkdir } from 'node:fs/promises'

const BBOX = '38.735,-9.1875,38.815,-9.085' // south,west,north,east
const AIRPORT = '38.752,-9.160,38.805,-9.105'
const query = `
[out:json][timeout:120][bbox:${BBOX}];
(
  way[aeroway];
  relation[aeroway];
  node[aeroway~"^(gate|parking_position|holding_position|windsock|navigationaid)$"];
  way[highway~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link)$"];
  way[highway~"^(residential|unclassified|service)$"](${AIRPORT});
  way[landuse~"^(grass|forest|meadow|cemetery|residential|industrial|commercial|retail|military|recreation_ground|allotments|farmland)$"];
  relation[landuse~"^(grass|forest|meadow|cemetery|residential|industrial|commercial|retail|military)$"];
  way[leisure~"^(park|pitch|golf_course|garden|stadium|sports_centre)$"];
  relation[leisure~"^(park|golf_course|garden)$"];
  way[natural~"^(wood|water|scrub|grassland|coastline)$"];
  relation[natural~"^(wood|water)$"];
  way[building];
  relation[building];
  way[railway~"^(rail|subway)$"];
  node[railway~"^(station|halt)$"];
  node[station=subway];
  way[railway=station];
  node[natural=tree];
  way[natural=tree_row];
  way[highway~"^(footway|path|pedestrian|steps)$"];
);
out geom;`

// Tried in turn. Each gets three minutes: a server that is busy may accept the request and then never answer.
const endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
for (const url of endpoints) {
  try {
    const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'airport-map-builder/1.0' }, signal: AbortSignal.timeout(180000) })
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`)
    const text = await res.text()
    const json = JSON.parse(text)
    await mkdir('.cache/osm', { recursive: true })
    await writeFile('.cache/osm/lppt.json', text)
    console.log(`${url}: ${json.elements.length} elements, ${(text.length / 1e6).toFixed(1)} MB, osm_base ${json.osm3s?.timestamp_osm_base}`)
    process.exit(0)
  } catch (e) {
    console.error(`${url} failed: ${e.message}`)
  }
}
process.exit(1)
