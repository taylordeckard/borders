# Borders

A daily geography game. Everyone starts from the same country and names its neighbors, then their neighbors, up to three borders away. Once a day they can also sail: name an ocean or sea, land in a country on it, and explore two rings there.

    npm install
    npm run dev      # play locally
    npm test
    npm run build    # static site in dist/
    npm run data     # rebuild the map, borders and daily schedule

The Practice link starts from a random country. Add `?start=TH` (any two-letter country code) to choose one. Practice games aren't saved.

- `src/game.ts`: rules, scoring, name search
- `src/map.ts`: the map
- `src/main.ts`: the page
- `scripts/waters.mjs`: the oceans and seas, and which countries touch them
- `scripts/build-data.mjs`: which countries count, border fixes, which countries can be starts

Map data: Natural Earth (public domain), via the `world-atlas` package.
