# The Metro

Metropolitano de Lisboa has an API with the waiting times of every platform: the next three trains and the seconds until each arrives. It does not say where the trains are. But a train is named at every station ahead of it, so the station where it is due soonest is its next one, and the seconds left say how far it still has to run. The page learns how long each stretch between two stations takes from the times themselves.

## The key

The API needs a key. Sign up at the [Metro's API store](https://api.metrolisboa.pt/store/), make an application, and subscribe it to `EstadoServicoML`. The application has a consumer key and a consumer secret. Give them to the Worker:

```
npx wrangler secret put ML_KEY
npx wrangler secret put ML_SECRET
```

On your computer, set `ML_KEY` and `ML_SECRET` in the environment, or in a file named `.env` beside `server.mjs`. Without them there are no Metro trains and the rest of the site works as before.

## How often it asks

The server asks the Metro once every 15 seconds while someone is watching. If the Metro fails, the server waits a minute before it asks again, and the page takes the Metro's trains off the map after 75 seconds without news.

## How the trains are drawn

The trains run along the Metro tracks of the map. Close up they are drawn like the trains above the ground, as cars with windows and a shadow, in the colour of their line. They run under the ground, so no building hides them. From further away each car is a short bar in the line's colour. A train's label is in its line's colour and shows only where the train is going. At the end of a line only the next train to leave is shown. The ones waiting behind it are in sidings, and the API says nothing about those.

The code is in `public/metro.js`. The station models are in `public/stations.js`.
