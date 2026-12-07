# Radar de Títulos

A personal recommender for movies, series and books that favors **discovery** over engagement.

Streaming platforms recommend what keeps you watching. Radar de Títulos does the opposite: it learns from what you liked and didn't like, and points you to things you probably wouldn't find on your own, like award winners, festival picks and smaller productions.

> Status: early stage (v0). The app interface is in Portuguese (pt-BR); code and docs are in English.

## How it works

1. **Titles with features.** A random mix of big hits, good titles from many decades and countries, and well-rated titles with few votes. Data comes from [TMDB](https://www.themoviedb.org/).
2. **Your ratings become training data.** Six options, from "watched and liked" to "not interested", plus "started and stopped" and "liked only some seasons" for series. Titles you want to see go to *My list*, with where to watch them in Brazil.
3. **Titles become vectors.** One-hot encoding for genre, decade, country, language and type; numbers (year, runtime, rating, votes) scaled to 0..1; each group has an adjustable weight (`app/public/features.js`).
4. **A small neural network learns your taste.** TensorFlow.js, trained in the browser; it reports its hit rate on ratings it did not see during training (`app/public/model.js`).
5. **Recommendations with a discovery bias.** Shown side by side with a "default" ranking (most popular), each with a short "why" (`app/public/radar.js`).
6. **You control it.** Weights per group, discovery strength, decades and type. The titles the model is most unsure about are shown first on the rating screen (active learning).

## Getting started (double-click)

1. Install [Node.js](https://nodejs.org/) (LTS), free.
2. On this page, click **Code > Download ZIP** and unzip it.
3. Double-click **`iniciar.bat`** (Windows) or **`iniciar.command`** (Mac).

The page opens in your browser. On the first run it guides you to create a free TMDB key (about 5 minutes, once) and then downloads the titles.

### From the terminal

```bash
git clone https://github.com/carlosvieira-dev/radar-de-titulos.git
cd radar-de-titulos
cp .env.example .env   # then paste your TMDB API key into .env
npm run fetch          # downloads a random mixed batch of titles (run again to add more)
npm run imdb           # adds IMDb ratings (downloads IMDb's public ratings file, at most once a day)
npm start              # opens the rating screen at http://localhost:3000
```

Your titles and ratings stay on your computer, in the `data/` folder.

## Roadmap

- [x] v0.1: fetch titles from TMDB and store their features
- [x] v0.2: rating screen
- [x] v0.3: first trained model, recommendations and comparison with the default ranking
- [x] v0.4: weights screen, decade filter, my list with where to watch, active learning
- [ ] Later: awards (Wikidata), online version, books, music

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.

IMDb ratings come from the [IMDb non-commercial datasets](https://developer.imdb.com/non-commercial-datasets/), for personal and non-commercial use. The file is downloaded to your computer and is never included in this repository.

## License

[MIT](LICENSE)
