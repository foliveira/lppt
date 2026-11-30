# Running Live LPPT

## On your computer

You need Node 22 or newer. The app has no dependencies.

```
npm start
```

Then open http://localhost:8020. Set `PORT` to use another port.

The Metro's trains need a key for the Metro's API. Set `ML_KEY` and `ML_SECRET` in the environment, or in a file named `.env` beside `server.mjs`. See [The Metro](metro.md) for how to get one. Without them there are no Metro trains and the rest of the site works as before.

The cars follow the real traffic if you set `HERE_KEY`, in the same way. See [The cars](cars.md) for how to get one. Without it the cars follow the clock.

## The tests

```
npm test
```

The tests use Node's own test runner. They do not use the network.

## Online, on Cloudflare Workers

```
npm install
npx wrangler login
npm run deploy
```

`npm install` is only needed for `wrangler`, the Cloudflare tool.

The settings are in `wrangler.jsonc`. The site is served at `lppt.live`. For this to work, the domain must be in the same Cloudflare account. Change the `routes` line to use your own domain.

`npm run dev:worker` runs the Cloudflare version on your computer, on port 8787.

On Cloudflare the planes come from the [feeder](feeder.md), which needs the `FEED_TOKEN` secret. The Metro needs the `ML_KEY` and `ML_SECRET` secrets. The real road traffic needs the `HERE_KEY` secret.

## The page's options

Useful keys: `+` and `-` zoom, the arrow keys move the map, `0` goes back to the start view, `L` shows or hides the names, `Esc` closes the plane panel.

The address takes these options:

| Option | What it does |
|---|---|
| `?sky=night`, `?sky=day` | Force night or day |
| `?holiday=1`, `?holiday=0` | Force a Lisbon bank holiday on or off (Ponte Vasco da Gama has more lights then) |
| `?cars=off` | Hide the cars |
| `?traffic=off` | Make the cars follow the clock only, not the real traffic |
| `?trains=off` | Hide the trains |
| `?metro=off` | Hide the Metro's trains |
| `?labels=on` | Start with the names showing |
| `?lang=pt`, `?lang=en` | Show the page in Portuguese or in English, whatever the browser prefers |
