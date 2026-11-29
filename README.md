# Tiny LIS

A small live model of Lisbon Humberto Delgado Airport (LIS / LPPT), in the spirit of tinysfo.com. Real aircraft land on runway 02/20, taxi and park on an illustrated map seen at an angle, like a model on a table, with the hills in relief and every building standing at its height; the weather and the daylight follow the real ones.

## Run

```
npm start        # http://localhost:8020 (PORT=... to change)
```

Node 20 or newer. The app itself has no dependencies; `npm install` is only needed for wrangler, to deploy.

## Deploy to Cloudflare Workers

```
npm install
npx wrangler login     # once
npm run deploy
```

`wrangler.jsonc` uploads `public/` as static assets, which Cloudflare serves without running any code, and sends everything else (the `/api/` routes) to `src/worker.mjs`. `npm run dev:worker` runs it locally on port 8787. `public/_headers` sets the response headers for the static files.

All live data goes through one Durable Object, `FeedHub`, of which there is a single instance for the whole world (created in western Europe). It is the only thing that talks to the upstream services, and it pushes each answer to every connected browser, so the number of upstream requests does not grow with the number of visitors. Durable Objects with SQLite storage, which is what the migration in `wrangler.jsonc` declares, are available on the free plan.

Two things to know before relying on it:

- adsb.fi answers 403 to requests from Cloudflare Workers, so the deployed site falls back to adsb.lol, which serves the same format (`FEEDS` in `src/upstream.mjs`; the one that answered last is asked first). If every feed fails, the page shows a notice and keeps the last positions.
- To use your own domain, add a `routes` entry with `custom_domain: true` to `wrangler.jsonc`.

## How it works

- `public/` is the whole front end: `app.js` (map, aircraft, panel), `iso.js` (the angled projection: the ground turned and squashed, heights drawn straight up), `terrain.js` (the ground's relief: elevations, the lift that puts the flat map onto them, hillshading), `buildings.js` (buildings as walls and roofs, their shadows, and the order to paint them in), `landmarks.js` (models of the landmarks), `planes.js` (aircraft models, sizes and airline colours), `sky.js` (sun elevation for the night tint). It draws on 2D canvases and loads nothing from other origins.
- The relief is drawn 1.6 times its true height (`TERRAIN_EXAGGERATION` in `iso.js`). Every ground point is moved up the screen by its elevation once, when the map's paths are built. Above about 1.9 the steepest slopes facing away from the viewer would fold over themselves; `build-map.mjs` prints how close they come. Buildings stand level on the ground at the middle of their footprint, with their walls reaching down to the ground at each corner.
- Landmarks with shapes people know have their own models in place of boxes: Torre Vasco da Gama, the cable-stayed span of Ponte Vasco da Gama, MEO Arena, the Oceanário, Gare do Oriente, Torres São Gabriel and São Rafael, Estádio José Alvalade, Estádio da Luz and Campo Pequeno (the map reaches a little further west than it otherwise would, to hold Luz). Each one claims the OpenStreetMap buildings it replaces by points that fall inside them, and is fitted to their footprints; a landmark whose buildings are not found after a rebuild of the map is left out, with a warning in the console, and the boxes stay. Models are faces and lines, lit, sorted back to front and painted as one building among the others.
- Each aircraft is a small model built from its type's span and length: a fuselage tube, wings low or high, engines under the wings or on the tail, a fin to the tail's height, T-tails where the type has one. Flat parts are paths drawn at their height; the fuselage's sides, the engines and the fin are projected point by point each frame.
- Aircraft in the air are drawn above their shadow, at the runway's level plus their height over the runway squeezed to about a third, so arrivals come down onto the runway; over higher ground they keep that squeezed height above it instead.
- The map's two lower canvases are slow to draw at wide views, so they are drawn with a margin beyond the screen's edges and, while the camera moves, only shifted and scaled with a CSS transform. They are drawn again when the margin runs out (or, once the camera rests, when less than a third of it is left), when a zoomed drawing comes to rest, and every second during a long zoom. The aircraft canvas is drawn every frame.
- Browsers never talk to the data sources. `src/hub.mjs` is a single poller that asks each source once per interval and hands the answer to every subscriber; `server.mjs` (local) keeps one in memory and `src/worker.mjs` (Cloudflare) keeps one in a Durable Object. The requests themselves are in `src/upstream.mjs`.
  - `/api/stream`: server-sent events, one stream per open page. `aircraft` every 2 s (adsb.fi or adsb.lol open data, 7 nm around the airport) and `weather` when the LPPT METAR from aviationweather.gov is refreshed, every 5 minutes. The page closes its stream while hidden, and with no streams open nothing is asked upstream.
  - `/api/aircraft` and `/api/weather`: the same data as plain JSON, used by the page only if the stream cannot be opened.
  - `/api/flight?hex=&callsign=`: route and airframe from adsbdb, asked for once per aircraft and kept 6 hours.
- `public/data/airport.json` is the map, baked from OpenStreetMap and a terrain model. Rebuild it with `npm run map` (downloads through Overpass, and the terrain tiles with `scripts/fetch-dem.mjs`, into `.cache/`, then projects and simplifies), or with `node scripts/build-map.mjs` alone from the last download. Building heights come from the `height` and `building:levels` tags, otherwise from the building's type or size. The terrain is resampled from Mapzen's Terrain Tiles (zoom 13, about 15 m per pixel) to a 40 m grid, smoothed, and stored in decimetres; `scripts/dem.mjs` reads the tiles with its own small PNG decoder.

## Useful to know

- `?sky=night` or `?sky=day` forces the lighting.
- Keys: `+`/`-` zoom, arrows pan, `0` resets the view, `Esc` deselects.
- Routes come from a community database keyed on callsign. A route that does not include Lisbon is hidden.
- Ground coverage depends on volunteer receivers, so a taxiing aircraft can go quiet for half a minute.
- Before putting this on the public internet, read the adsb.fi open data terms: the API is for personal, non-commercial use and asks for attribution.

## Data

Map data © OpenStreetMap contributors (ODbL). Aircraft positions from adsb.fi or adsb.lol (ODbL). Routes and airframes from adsbdb. Weather from aviationweather.gov.

Terrain from Mapzen's Terrain Tiles on AWS ([attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)). For this area: Europe terrain data produced using Copernicus data and information funded by the European Union (EU-DEM layers); SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey; global ETOPO1 terrain data from the U.S. National Oceanic and Atmospheric Administration.

## Licence

The code is licensed under the [European Union Public Licence 1.2](LICENSE) (EUPL-1.2). The baked map in `public/data/airport.json` is derived from OpenStreetMap and stays under the ODbL, and the terrain in it under the terms of its sources above.
