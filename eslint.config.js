import js from '@eslint/js';
import globals from 'globals';

// Functions defined in src/shared.js, which loads before app.js as a classic
// script, so its top-level declarations are globals in the browser.
const sharedGlobals = Object.fromEntries([
  'GENRE_BUCKETS',
  'bucketsForGenres',
  'escapeHtml',
  'normalizeTitle',
  'stripLeadingArticle',
  'formatRuntime',
  'formatServiceName',
  'compareByTitle',
  'compareByCreator',
  'groupByYear',
  'groupByTitle',
  'groupByDateAdded',
  'deduplicateBooks',
  'parseDelimitedRows',
  'mapRankingColumns',
  'parseRankingCsv',
  'buildRankingIndex',
  'rankingYearsCompatible',
  'matchFilmRankings',
  'buildAmazonBookUrl',
  'getSpotifyAlbumId',
  'buildSpotifyAppUrl',
  'buildSpotifyWebUrl',
  'buildStreamingUrl',
  'debounce',
  'mergeStreamingSources',
  'sourceMatchesService',
].map(name => [name, 'readonly']));

export default [
  { ignores: ['node_modules/**'] },
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    files: ['app.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, ...sharedGlobals },
    },
  },
  {
    files: ['src/shared.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.browser, module: 'readonly' },
    },
  },
  {
    files: ['sw.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.serviceworker },
    },
  },
  {
    files: ['netlify/functions/**/*.js', 'migrate.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['netlify/functions/spotify-token.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
];
