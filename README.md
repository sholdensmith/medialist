# MediaList

A unified media tracking app for albums, films, and books.

## Features

- **Music**: Search Spotify, track albums by release year
- **Films**: Search Watchmode, track streaming availability, mark as "In Library", import best-of/ranking lists from CSV to badge films (e.g. "TSPDT #934")
- **Books**: Search Open Library + Google Books, track reading status, add tags/notes
- **Ratings & notes** on every item via the details modal (click a poster)
- **PWA**: installable on your phone; the last-loaded version opens offline

## Setup

1. Create a Supabase project at [supabase.com](https://supabase.com)
2. Run the SQL from `SETUP.md` to create the database table
3. Deploy to Netlify
4. Add environment variables in Netlify:
   - `SPOTIFY_CLIENT_ID`
   - `SPOTIFY_CLIENT_SECRET`
5. Enter your API keys in the app setup screen

See `SETUP.md` for detailed instructions.

## API Keys Required

- **Supabase**: URL + anon key (free tier works)
- **Spotify**: Client ID + Secret from [developer.spotify.com](https://developer.spotify.com)
- **Watchmode**: API key from [watchmode.com](https://api.watchmode.com) (free tier: 1000 requests/month)
- **OMDb** (optional): API key from [omdbapi.com](https://www.omdbapi.com)

## Migration

If you have existing data from book-readlist or film-lookup:

1. Export data from the old app (Settings > Export)
2. Import into MediaList (Settings > Import Data)

Or use the migration script:
```bash
SUPABASE_URL=https://xxx.supabase.co SUPABASE_KEY=xxx node migrate.js
```

## Local Development

Just open `index.html` in a browser. No build step required.

For Spotify to work locally, you'll need to either:
- Use `netlify dev` to run the Netlify function locally
- Enter your Spotify client secret directly (less secure)

When deployed (or under `netlify dev`), the app gets its Spotify token from the
Netlify function, so no Spotify secret ever needs to be entered in the browser.

## Tests & Linting

Pure logic (CSV parsing, ranking matching, sorting, escaping) lives in
`src/shared.js` and is unit-tested:

```bash
npm install
npm test      # Vitest unit tests
npm run lint  # ESLint
```

Both run in CI on every pull request.

## License

MIT
