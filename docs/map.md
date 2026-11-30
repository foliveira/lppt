# The map

The map is built once and saved in `public/data/airport.json`. To build it again:

```
npm run map
```

This downloads the map data from OpenStreetMap and the ground heights from Mapzen's Terrain Tiles. It saves them in `.cache/`. Then it turns them into one file.

To rebuild from the last download, without downloading again:

```
node scripts/build-map.mjs
```

Building heights come from OpenStreetMap when they are there. If not, the script guesses from the kind of building and its size. The hills are drawn 1.6 times taller than they are, so you can see them.

## Landmarks

The landmark drawings (`public/landmarks.js`) replace the OpenStreetMap buildings they stand on. If a rebuild of the map no longer has those buildings, the drawing is left out, the plain buildings stay, and the browser console shows a warning.

A landmark is a flat drawing, not a 3D model. The map is always seen from the same angle and lit from the same side, so each landmark is drawn once for that view: walls in a lit or a shaded tone, round parts as one shape with a blend of light across it, and lines for floors, ribs and cables. Its shadow and its place among the other buildings come from simple blocks on its real footprint.

## The airport's buildings

The airport's buildings (`public/airport.js`) are drawn the same way, but by rule instead of by hand. A terminal gets glass walls and a roof with roof lights and plant on it. A jet bridge follows the line the map has for it, from a round head at the terminal to the cab at the plane's door. A hangar gets doors on the walls that face an apron. A car park gets decks and parked cars. A terminal that is still being built stays a plain box.

## The stations

Every station has a model of its kind (`public/stations.js`). A railway halt has platforms with glass shelters. A railway station has platforms under canopies and a footbridge with lift towers. A Metro station under the ground shows its entrance, a stair behind a low parapet with the red M on a post. The Metro stations above the ground (Campo Grande, Senhor Roubado, Odivelas) are glazed halls under a vault. Gare do Oriente has its own drawing.
