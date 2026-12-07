# Radar de Títulos

A personal recommender for movies, series and books that favors **discovery** over engagement.

Streaming platforms recommend what keeps you watching. Radar de Títulos does the opposite: it learns from what you liked and didn't like, and points you to things you probably wouldn't find on your own, like award winners, festival picks and smaller productions.

> Status: early stage (v0). The app interface is in Portuguese (pt-BR); code and docs are in English.

## How it works (planned)

1. **Titles with features.** Each title gets comparable features: genres, year, runtime, country, rating, awards. Movie and series data come from [TMDB](https://www.themoviedb.org/); books from [Open Library](https://openlibrary.org/).
2. **Your ratings become training data.** "Watched and liked", "didn't like", "want to watch" and so on.
3. **Titles become vectors.** One-hot encoding for categories, normalization for numbers, with adjustable weights.
4. **A small neural network learns your taste.** Built with TensorFlow.js.
5. **Recommendations with a discovery bias.** Compared side by side with a "default" ranking, so you can see the difference.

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
npm start              # opens the rating screen at http://localhost:3000
```

Your titles and ratings stay on your computer, in the `data/` folder.

## Roadmap

- [x] v0.1: fetch titles from TMDB and store their features
- [x] v0.2: rating screen
- [ ] v0.3: first trained model and recommendations
- [ ] Later: books, music, weight-tuning screen, comparison with the default ranking

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.

## License

[MIT](LICENSE)
