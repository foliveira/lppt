<p align="center"><img src="public/logo.svg" alt="" width="96" /></p>

# Live LPPT

A small live model of Humberto Delgado Airport in Lisbon (LPPT). You see real planes land, taxi, park and take off on a drawn map. The weather and the time of day are real too.

It runs at https://lppt.live.

The idea comes from [TinySFO](https://tinysfo.com), but Live LPPT was built from scratch.

## What you see

- The airport and the city around it, drawn at an angle, with hills and buildings that have height.
- Live planes, drawn to scale in their airline's colours.
- Click a plane to see its flight, route, type and speed. You can follow it or search for it.
- The airport's own vehicles that carry a transponder: apron buses, the yellow operations cars and baggage tractors. The feed sends them with the planes (callsign FM and a number, registration and type `GND`), but they are not in the list of planes. They are drawn on the apron where the feed puts them. The feed does not say what kind of vehicle each one is, so the page picks one from its address.
- The current wind, weather and the runway in use.
- Cars on the main roads. They are not real cars. There are more of them, and they go slower, at the hours when Lisbon's roads are busy.
- At night the map gets dark and the runway and taxiway lights come on.
- Famous places have their own drawings: Torre Vasco da Gama, Ponte Vasco da Gama, MEO Arena, the Oceanário, Gare do Oriente, the São Gabriel and São Rafael towers, the Alvalade and Luz stadiums, and Campo Pequeno. So do the other buildings of Expo 98: Centro Vasco da Gama, Casino Lisboa, Pavilhão de Portugal, Pavilhão do Conhecimento and FIL, and the Vodafone building beside them.
- Hospital de Santa Maria, Instituto Superior Técnico with its two towers, ISEL, and the Cidade Universitária: the Reitoria and the Aula Magna, the faculties, Torre do Tombo, the Biblioteca Nacional, ISCTE and Universidade Católica. Each of their buildings is drawn on its own footprint.
- The airport's buildings in detail: the terminals with their glass, roof lights and roof plant, the jet bridges, the hangars with their doors, the car parks with parked cars, the cargo sheds, and the control tower.
- Trees in the streets, parks and woods, and the footpaths in the parks.
- Trains on the railways: CP's suburban, Intercidades, Alfa Pendular and regional trains, Fertagus, and freight. They are estimated from the timetables, not tracked live (see [The trains](#the-trains)).
- The Metro's trains, in the colours of their lines, where the site has a key for the Metro's API. They are placed from the Metro's own waiting times (see [The Metro](#the-metro)).
- Every station has a model of its kind. A railway halt has platforms with glass shelters. A railway station has platforms under canopies and a footbridge with lift towers. A Metro station under the ground shows its entrance, a stair behind a low parapet with the red M on a post. The Metro stations above the ground (Campo Grande, Senhor Roubado, Odivelas) are glazed halls under a vault. Gare do Oriente has its own drawing.

The map starts without the names of places. The tag button in the panel, or the `L` key, shows the names of places, buildings and stations. The page remembers the choice. The planes' callsigns and the trains' labels are always shown, and so are the airfield's own signs: the runway's numbers, the taxiways' letters, and the numbers of the stands and gates.

A train's label is a small tag in the colour of its kind, with a letter for the kind and the place it is going to: U for Urbano, F for Fertagus, A for Alfa Pendular, I for Intercidades, R for Regional and C for cargo. A freight train shows only its letter. The Trains section of the panel has the key to the letters, how many trains of each kind are on the map, and how their places are worked out. A Metro train's label is in its line's colour and shows only where the train is going.

The page is in English. If the browser lists Portuguese before English among its languages, the page is in European Portuguese. The names on the map are the places' own names, in Portuguese, in both.

Useful keys: `+` and `-` zoom, the arrow keys move the map, `0` goes back to the start view, `L` shows or hides the names, `Esc` closes the plane panel.

Add `?sky=night` or `?sky=day` to the address to force night or day. Add `?cars=off` to hide the cars, `?trains=off` to hide the trains, or `?metro=off` to hide the Metro's trains. Add `?labels=on` to start with the names showing. Add `?lang=pt` or `?lang=en` to choose the language.

## Run it on your computer

You need Node 22 or newer. The app has no dependencies.

```
npm start
```

Then open http://localhost:8020. Set `PORT` to use another port.

## Run the tests

```
npm test
```

The tests use Node's own test runner. They do not use the network.

## Put it online (Cloudflare Workers)

```
npm install
npx wrangler login
npm run deploy
```

`npm install` is only needed for `wrangler`, the Cloudflare tool.

The settings are in `wrangler.jsonc`. The site is served at `lppt.live`. For this to work, the domain must be in the same Cloudflare account. Change the `routes` line to use your own domain.

`npm run dev:worker` runs the Cloudflare version on your computer, on port 8787.

## How it works

### The page

Everything the browser needs is in `public/`. It draws on canvases and loads nothing from other sites.

| File | What it does |
|---|---|
| `app.js` | The map, the planes, the side panel, the mouse and keyboard |
| `i18n.js` | The page's words in English and Portuguese, and which of the two to use |
| `iso.js` | The angled view |
| `terrain.js` | The height of the ground and its shading |
| `buildings.js` | Buildings with walls, roofs and shadows |
| `art.js` | The kit the drawn buildings are made with: walls, roofs, vaults, round towers |
| `landmarks.js` | Drawings of famous buildings, in place of plain boxes |
| `campus.js` | The hospital and the schools: many buildings each, dressed by rule on their own footprints |
| `airport.js` | Drawings of the airport's terminals, hangars, car parks and tower |
| `trees.js` | Where the trees stand and how they are drawn |
| `planes.js` | Plane shapes, sizes and airline colours |
| `cars.js` | The made-up cars: how many there are, where they drive and what hides them |
| `vehicles.js` | Tells the airport's vehicles in the feed from the planes, and which kind each is drawn as |
| `trains.js` | The trains: the railways as a network, the lines and their usual timetables, and where each train is at a given time |
| `metro.js` | The Metro's trains: the four lines and their stations, and where each train is, worked out from the waiting times |
| `stations.js` | The models of the railway and Metro stations |
| `sky.js` | Where the sun is, for day and night |
| `data/airport.json` | The map itself |

### The live data

The browser never talks to the data services. It talks only to our server. The server asks each service once and sends the answer to every open page. So ten visitors cost the data services the same as one.

When nobody is looking at the site, the server asks for nothing.

| Address | What it gives |
|---|---|
| `/api/stream` | A live stream: planes every 2 seconds, weather when it changes, the Metro's waiting times every 15 seconds |
| `/api/aircraft`, `/api/weather`, `/api/metro` | The same data as plain JSON. The page uses these only if the stream does not work |
| `/api/flight?hex=&callsign=` | Route and plane details, for planes that are on the map now |

The code for this is in three files:

- `src/upstream.mjs` asks the data services.
- `src/hub.mjs` shares each answer with all open pages.
- `server.mjs` runs it on your computer. `src/worker.mjs` runs it on Cloudflare, inside one Durable Object that serves the whole world.

### The feeder

There is one problem on Cloudflare. adsb.fi, the service with the plane positions, does not answer requests that come from Cloudflare. The other free service, adsb.lol, allows only 500 requests a day.

So on Cloudflare the site does not fetch the planes itself. A small program called the feeder runs on another machine. It fetches the planes and pushes them to the site. The feeder is not part of this repository.

How the two talk:

1. The feeder opens a WebSocket to `/api/ingest`. It sends a secret token in the `Authorization` header.
2. The site sends `start` when someone opens the map, and `stop` when the last visitor leaves.
3. Between `start` and `stop`, the feeder sends the planes every 2 seconds as JSON: `{ now, source, ac: [...] }`.
4. The feeder sends `ping` every 30 seconds and the site answers `pong`.

To turn this on, give the Worker the token:

```
npx wrangler secret put FEED_TOKEN
```

Without this secret, `/api/ingest` does not exist.

The site checks every field of what the feeder sends. If the token leaks, someone could show wrong planes until you change it. They could not do anything else.

If the feeder stops, the site waits 8 seconds and then tries the data services itself. On Cloudflare that means slow updates from adsb.lol.

### The Metro

Metropolitano de Lisboa has an API with the waiting times of every platform: the next three trains and the seconds until each arrives. It does not say where the trains are. But a train is named at every station ahead of it, so the station where it is due soonest is its next one, and the seconds left say how far it still has to run. The page learns how long each stretch between two stations takes from the times themselves.

The API needs a key. Sign up at the [Metro's API store](https://api.metrolisboa.pt/store/), make an application, and subscribe it to `EstadoServicoML`. The application has a consumer key and a consumer secret. Give them to the Worker:

```
npx wrangler secret put ML_KEY
npx wrangler secret put ML_SECRET
```

On your computer, set `ML_KEY` and `ML_SECRET` in the environment, or in a file named `.env` beside `server.mjs`. Without them there are no Metro trains and the rest of the site works as before.

The server asks the Metro once every 15 seconds while someone is watching. If the Metro fails, the server waits a minute before it asks again, and the page takes the Metro's trains off the map after 75 seconds without news.

The trains run along the Metro tracks of the map. Close up they are drawn like the trains above the ground, as cars with windows and a shadow, in the colour of their line. They run under the ground, so no building hides them. From further away each car is a short bar in the line's colour. At the end of a line only the next train to leave is shown. The ones waiting behind it are in sidings, and the API says nothing about those.

### The map

The map is built once and saved in `public/data/airport.json`. To build it again:

```
npm run map
```

This downloads the map data from OpenStreetMap and the ground heights from Mapzen's Terrain Tiles. It saves them in `.cache/`. Then it turns them into one file.

To rebuild from the last download, without downloading again:

```
node scripts/build-map.mjs
```

Building heights come from OpenStreetMap when they are there. If not, the script guesses from the kind of building and its size.

The landmark drawings replace the OpenStreetMap buildings they stand on. If a rebuild of the map no longer has those buildings, the drawing is left out, the plain buildings stay, and the browser console shows a warning.

A landmark is a flat drawing, not a 3D model. The map is always seen from the same angle and lit from the same side, so each landmark is drawn once for that view: walls in a lit or a shaded tone, round parts as one shape with a blend of light across it, and lines for floors, ribs and cables. Its shadow and its place among the other buildings come from simple blocks on its real footprint.

The airport's buildings are drawn the same way, but by rule instead of by hand. A terminal gets glass walls and a roof with roof lights and plant on it. A jet bridge follows the line the map has for it, from a round head at the terminal to the cab at the plane's door. A hangar gets doors on the walls that face an apron. A car park gets decks and parked cars. A terminal that is still being built stays a plain box.

### The trees

OpenStreetMap has about 17,000 trees in this area, mapped one by one or as rows along streets. The page draws each of them where it is mapped.

Most parks and woods are mapped only as an area, without their trees. The page plants those itself: many trees in a wood, fewer in a park or garden, bushes in scrub. It leaves out roads, paths, water, sports pitches, buildings and the airfield. A park that already has its trees mapped gets no more. The made-up trees stand in the same places every time you open the page.

From far away a tree is a dot. Zoom in and it has a crown, a shadow and a trunk. Pines, cypresses and palms look different from the other trees where the map says what a tree is.

### The cars

No free service gives the positions of real cars, so the page makes them up. It does not ask any server for them.

The map file says, for each main road, whether it is one-way, how many lanes it has and its speed limit. These come from OpenStreetMap. Where a road has no lane count or no limit, the page uses a usual value for that kind of road.

The number of cars and their speed follow the clock in Lisbon. Working days have a peak around 08:30 and another around 18:00. Nights and weekends are quieter. A car drives on the right, follows its road, and at the end picks one of the roads that continue from there. Where the road leaves the map or enters a tunnel, the car fades out and a new one appears somewhere else.

Cars do not stop at lights or for each other. They appear only when you zoom in a little.

### The trains

No open service gives the positions of CP's trains, so the page estimates them from the timetables. Nothing is fetched for them.

`trains.js` holds each line's usual pattern: where its trains come from and go to, where they stop, and how often they run in the morning and evening peaks, the rest of the day, the evening and at weekends. From that it works out each day's trains. A train is drawn where that timetable puts it: it speeds up and slows down like a train, runs at its line's speed between stations, and waits at each stop. The clock is the same for everyone, so every visitor sees the same trains.

The lines are the Urbanos de Lisboa (Sintra, Azambuja, Santa Apolónia to Alverca), Fertagus to Roma-Areeiro, the Alfa Pendular and Intercidades to Porto, the Intercidades to the Algarve, the regional trains on the Linha do Norte, and freight through Bobadela. The patterns are approximations of the published timetables, not the timetables themselves, so a train on the map may be some minutes off the real one. Late and cancelled trains are not known.

The routes follow the railways of the map. Where the map leaves a track out because it runs in a tunnel, the train goes through the gap out of sight. Trains going opposite ways keep to separate tracks wherever there are two.

## Good to know

- Plane positions come from volunteers with radio receivers. A plane on the ground can go quiet for half a minute.
- Routes come from a public list made by volunteers. Sometimes it is wrong. If a route does not include Lisbon, the page hides it.
- Do not use this for navigation.

## Acknowledgements

The page has the same list, under "Acknowledgements" in the side panel.

### Live data

- Plane positions: [adsb.fi](https://adsb.fi). It allows its data for personal, non-commercial use. [adsb.lol](https://adsb.lol) (ODbL) is the backup.
- Routes and plane details: [adsbdb](https://www.adsbdb.com).
- Metro waiting times: [Metropolitano de Lisboa](https://www.metrolisboa.pt), through its `EstadoServicoML` API.
- Weather and METAR: [aviationweather.gov](https://aviationweather.gov), from the Aviation Weather Center of NOAA in the United States.
- Day and night: the page works out where the sun is. It uses the short formulas of the Astronomical Almanac.

### The map

- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, under the ODbL. The script downloads it through the Overpass API. The buildings, the roads with their lanes and speed limits, the railways, the stations, the airfield and the mapped trees all come from it.
- Ground heights: Mapzen Terrain Tiles on AWS ([full credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)). For this area: Europe terrain data produced using Copernicus data and information funded by the European Union (EU-DEM layers); SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey; global ETOPO1 terrain data from the U.S. National Oceanic and Atmospheric Administration.
- Plane sizes: the real wingspan and length of each type of plane.

### Estimated or made up

- The trains are estimated from the usual timetables of CP and Fertagus. Nobody tracks them, so a late or cancelled train still shows on time.
- The Metro's trains are placed from the waiting times the Metro gives, so a train is where those times say it should be, not where a sensor saw it. Between two stations its place is an estimate.
- The cars on the roads are made up. How many there are and how fast they go follow the usual traffic in Lisbon for the hour, not today's traffic.
- Most trees in parks and woods are made up. So are the cars in the car parks and the equipment on the terminal roofs.
- If OpenStreetMap has no height for a building, the height is a guess from the kind of building and its size.
- The landmarks, the airport buildings and the stations are drawings made for this site. They stand where the real buildings stand, but the details are not exact.
- The planes have a few simple shapes. Their colours are a simple version of their airline's colours.
- The hills are drawn 1.6 times taller than they are, so you can see them.
- The logo is a simple drawing after the coat of arms of Lisbon: a ship with two ravens.

### Inspiration

The idea comes from [TinySFO](https://tinysfo.com), which does the same for San Francisco. Live LPPT was built from scratch, with its own code and drawings.

## Licence

Live LPPT is made by [Fabio Oliveira](https://github.com/foliveira). The code is on [GitHub](https://github.com/foliveira/lppt). It is under the [European Union Public Licence 1.2](LICENSE) (EUPL-1.2).

The map file `public/data/airport.json` is made from OpenStreetMap data, so it stays under the ODbL.
