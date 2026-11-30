# The live data

The browser never talks to the data services. It talks only to our server. The server asks each service once and sends the answer to every open page. So ten visitors cost the data services the same as one.

When nobody is looking at the site, the server asks for nothing.

| Address | What it gives |
|---|---|
| `/api/stream` | A live stream: planes every 2 seconds, weather when it changes, the Metro's waiting times every 15 seconds, the road traffic every 15 minutes |
| `/api/aircraft`, `/api/weather`, `/api/metro`, `/api/traffic` | The same data as plain JSON. The page uses these only if the stream does not work |
| `/api/flight?hex=&callsign=` | Route and plane details, for planes that are on the map now |
| `/api/ingest` | Where the [feeder](feeder.md) pushes the planes, on Cloudflare only |

The code for this is in `src/upstream.mjs`, `src/hub.mjs`, `server.mjs` and `src/worker.mjs` (see [How the code is laid out](architecture.md)).

## The services

- Plane positions come from [adsb.fi](https://adsb.fi), with [adsb.lol](https://adsb.lol) as the backup. On Cloudflare they come through the [feeder](feeder.md).
- Routes and plane details come from [adsbdb](https://www.adsbdb.com).
- Weather and METAR come from [aviationweather.gov](https://aviationweather.gov).
- The Metro's waiting times come from the Metro's own API (see [The Metro](metro.md)).
- How the road traffic is moving comes from [HERE](https://www.here.com)'s Traffic API (see [The cars](cars.md)).

## The airport's vehicles

The airport's own vehicles that carry a transponder come in the plane feed: apron buses, the yellow operations cars and baggage tractors. They have the callsign FM and a number, and registration and type `GND`. `public/vehicles.js` tells them from the planes, so they are not in the list of planes. They are drawn on the apron where the feed puts them. The feed does not say what kind of vehicle each one is, so the page picks one from its address.

## What to expect from the data

- Plane positions come from volunteers with radio receivers. A plane on the ground can go quiet for half a minute.
- Routes come from a public list made by volunteers. Sometimes it is wrong. If a route does not include Lisbon, the page hides it.
