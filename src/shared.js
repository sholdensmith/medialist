// MediaList - shared pure helpers
//
// Loaded as a classic <script> in the browser (before app.js, so its
// top-level functions are globals) and require()d by the Vitest unit tests
// (src/package.json marks this directory as CommonJS).

// ============================================================================
// Genre buckets
// ============================================================================

// First match wins. "Pop" is last as a catch-all.
const GENRE_BUCKETS = [
  { name: 'Hip-Hop', match: ['hip hop', 'rap', 'trap', 'drill', 'grime'] },
  { name: 'Metal', match: ['metal', 'doom', 'sludge', 'grindcore'] },
  { name: 'Rock', match: ['rock', 'punk', 'hardcore', 'emo', 'grunge', 'shoegaze'] },
  { name: 'Ambient', match: ['ambient', 'drone', 'new age'] },
  { name: 'Electronic', match: ['electronic', 'techno', 'house', 'edm', 'dubstep', 'drum and bass', 'idm', 'synthwave', 'trance', 'breakbeat'] },
  { name: 'R&B/Soul', match: ['r&b', 'soul', 'funk', 'motown'] },
  { name: 'Jazz', match: ['jazz', 'bossa nova', 'swing', 'bebop'] },
  { name: 'Classical', match: ['classical', 'baroque', 'opera', 'chamber', 'orchestra', 'symphony'] },
  { name: 'Blues', match: ['blues'] },
  { name: 'Folk', match: ['folk', 'americana', 'bluegrass', 'singer-songwriter'] },
  { name: 'Country', match: ['country', 'honky tonk'] },
  { name: 'Reggae', match: ['reggae', 'dub', 'dancehall', 'ska'] },
  { name: 'Latin', match: ['latin', 'reggaeton', 'salsa', 'cumbia'] },
  { name: 'World', match: ['afrobeats', 'k-pop', 'j-pop', 'bollywood', 'arabic', 'mandopop'] },
  { name: 'Pop', match: ['pop'] },
];

function bucketsForGenres(genres) {
  const result = new Set();
  (genres || []).forEach(g => {
    const lower = g.toLowerCase();
    const hit = GENRE_BUCKETS.find(b => b.match.some(m => lower.includes(m)));
    if (hit) result.add(hit.name);
  });
  return result;
}

// ============================================================================
// Text helpers
// ============================================================================

function escapeHtml(str) {
  if (str === null || str === undefined || str === '') return '';
  return String(str).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function normalizeTitle(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function stripLeadingArticle(title) {
  return (title || '').replace(/^(the|an|a)\s+/i, '').trim();
}

function formatRuntime(minutes) {
  const total = parseInt(minutes, 10);
  if (!Number.isFinite(total) || total <= 0) return '';
  return `${total} min`;
}

function formatServiceName(name) {
  const renames = {
    'Max': 'HBO Max',
    'MAX': 'HBO Max',
    'Max Amazon Channel': 'HBO Max',
    'HBO': 'HBO Max',
  };
  return renames[name] || name;
}

// ============================================================================
// Sorting & grouping
// ============================================================================

function compareByTitle(a, b) {
  const titleA = stripLeadingArticle(a.title || a.name || '');
  const titleB = stripLeadingArticle(b.title || b.name || '');
  const primary = titleA.localeCompare(titleB, undefined, { sensitivity: 'base' });
  if (primary !== 0) return primary;
  const fullA = (a.title || a.name || '');
  const fullB = (b.title || b.name || '');
  const secondary = fullA.localeCompare(fullB, undefined, { sensitivity: 'base' });
  if (secondary !== 0) return secondary;
  return (a.id || '').toString().localeCompare((b.id || '').toString());
}

function compareByCreator(a, b) {
  const creatorA = stripLeadingArticle(a.creator || a.artist || '');
  const creatorB = stripLeadingArticle(b.creator || b.artist || '');
  const primary = creatorA.localeCompare(creatorB, undefined, { sensitivity: 'base' });
  if (primary !== 0) return primary;
  return compareByTitle(a, b);
}

function groupByYear(items, compareFn = compareByTitle) {
  const groups = new Map();

  items.forEach(item => {
    const year = item.year || 'Unknown';
    if (!groups.has(year)) {
      groups.set(year, []);
    }
    groups.get(year).push(item);
  });

  // Sort by year descending (newest first)
  return Array.from(groups.entries())
    .sort((a, b) => {
      if (a[0] === 'Unknown') return 1;
      if (b[0] === 'Unknown') return -1;
      return b[0] - a[0];
    })
    .map(([year, items]) => {
      items.sort(compareFn);
      return { year, items };
    });
}

function groupByTitle(items, compareFn = compareByTitle) {
  const groups = new Map();

  items.forEach(item => {
    const title = item.title || item.name || '';
    const strippedTitle = stripLeadingArticle(title);
    const firstChar = strippedTitle.charAt(0).toUpperCase();
    const letter = /[A-Z]/.test(firstChar) ? firstChar : '#';

    if (!groups.has(letter)) {
      groups.set(letter, []);
    }
    groups.get(letter).push(item);
  });

  // Sort by letter
  return Array.from(groups.entries())
    .sort((a, b) => {
      if (a[0] === '#') return 1;
      if (b[0] === '#') return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([letter, items]) => {
      items.sort(compareFn);
      return { year: letter, items };
    });
}

// Newest first by date_added; items without one go last.
function groupByDateAdded(items) {
  const sorted = [...items].sort((a, b) => {
    const dateA = a.date_added || '';
    const dateB = b.date_added || '';
    if (dateA && dateB) return dateB.localeCompare(dateA);
    if (dateA) return -1;
    if (dateB) return 1;
    return compareByTitle(a, b);
  });
  return [{ year: 'Recently Added', items: sorted }];
}

// ============================================================================
// Books
// ============================================================================

function deduplicateBooks(books) {
  const seen = new Map();
  return books.filter(book => {
    const key = normalizeTitle(book.title) + '|' + normalizeTitle(book.author);
    if (seen.has(key)) return false;
    seen.set(key, true);
    return true;
  });
}

// ============================================================================
// Ranking lists (CSV import + film matching)
// ============================================================================

// Parses CSV/TSV text into rows of fields, handling quoted fields
function parseDelimitedRows(text) {
  const newlineIndex = text.indexOf('\n');
  const firstLine = newlineIndex >= 0 ? text.slice(0, newlineIndex) : text;
  const delimiter = [',', '\t', ';'].reduce((best, d) =>
    firstLine.split(d).length > firstLine.split(best).length ? d : best);

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some(f => f.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some(f => f.trim() !== '')) rows.push(row);

  return rows;
}

// Figures out which column is which, with or without a header row
function mapRankingColumns(rows) {
  const header = rows[0].map(c => c.trim().toLowerCase());
  const findCol = names => header.findIndex(h => names.some(n => h === n || h.includes(n)));

  const headerTitle = findCol(['title', 'film', 'movie', 'name']);
  if (headerTitle >= 0) {
    return {
      hasHeader: true,
      title: headerTitle,
      rank: findCol(['rank', 'position', 'pos', 'no.', '#']),
      year: findCol(['year', 'release']),
      imdb: findCol(['imdb'])
    };
  }

  // No header: classify columns by sampling values
  const sample = rows.slice(0, 25);
  const colCount = rows[0].length;
  const stats = [];
  for (let c = 0; c < colCount; c++) {
    let imdb = 0, ints = 0, yearish = 0, filled = 0;
    sample.forEach(r => {
      const v = (r[c] || '').trim();
      if (!v) return;
      filled++;
      if (/^tt\d{5,}$/i.test(v)) imdb++;
      if (/^#?\d+\.?$/.test(v)) {
        ints++;
        const n = parseInt(v.replace(/\D/g, ''), 10);
        if (n >= 1880 && n <= 2100) yearish++;
      }
    });
    stats.push({
      imdb: filled > 0 && imdb / filled > 0.8,
      int: filled > 0 && ints / filled > 0.8,
      yearish: filled > 0 && yearish / filled > 0.8
    });
  }

  const intCols = stats.map((s, c) => (s.int && !s.imdb ? c : -1)).filter(c => c >= 0);
  const year = intCols.find(c => stats[c].yearish);
  const rank = intCols.find(c => c !== year);
  return {
    hasHeader: false,
    title: stats.findIndex(s => !s.int && !s.imdb),
    rank: rank === undefined ? -1 : rank,
    year: year === undefined ? -1 : year,
    imdb: stats.findIndex(s => s.imdb)
  };
}

function parseRankingCsv(text) {
  const rows = parseDelimitedRows(text);
  if (rows.length === 0) return [];

  const cols = mapRankingColumns(rows);
  if (cols.title < 0) {
    throw new Error('Could not find a title column. Add a header row like "rank,title,year".');
  }

  const dataRows = cols.hasHeader ? rows.slice(1) : rows;
  return dataRows.map(row => {
    const title = (row[cols.title] || '').trim();
    if (!title) return null;
    const rankDigits = cols.rank >= 0 ? (row[cols.rank] || '').replace(/\D/g, '') : '';
    const yearMatch = cols.year >= 0 ? (row[cols.year] || '').match(/(18|19|20)\d{2}/) : null;
    const imdbRaw = cols.imdb >= 0 ? (row[cols.imdb] || '').trim() : '';
    return {
      title,
      rank: rankDigits ? parseInt(rankDigits, 10) : null,
      year: yearMatch ? parseInt(yearMatch[0], 10) : null,
      imdb_id: /^tt\d+$/i.test(imdbRaw) ? imdbRaw.toLowerCase() : null
    };
  }).filter(Boolean);
}

function buildRankingIndex(entries) {
  const byImdb = new Map();
  const byTitle = new Map();
  entries.forEach(entry => {
    if (entry.imdb_id) {
      const key = entry.imdb_id.trim().toLowerCase();
      if (!byImdb.has(key)) byImdb.set(key, []);
      byImdb.get(key).push(entry);
    }
    const titleKey = normalizeTitle(entry.title);
    if (titleKey) {
      if (!byTitle.has(titleKey)) byTitle.set(titleKey, []);
      byTitle.get(titleKey).push(entry);
    }
  });
  return { byImdb, byTitle };
}

// Sources often disagree by a year on release dates, so allow ±1
function rankingYearsCompatible(a, b) {
  if (!a || !b) return true;
  return Math.abs(a - b) <= 1;
}

// Returns at most one ranking entry per list for a film. IMDb ID matches win;
// otherwise fall back to normalized title + year.
function matchFilmRankings(film, index) {
  if (!index || (index.byImdb.size === 0 && index.byTitle.size === 0)) return [];

  const byList = new Map();
  const consider = entry => {
    if (!byList.has(entry.list_name)) byList.set(entry.list_name, entry);
  };

  const filmImdb = (film.imdb_id || '').trim().toLowerCase();
  if (filmImdb) {
    (index.byImdb.get(filmImdb) || []).forEach(consider);
  }

  (index.byTitle.get(normalizeTitle(film.title)) || [])
    .filter(e => !(e.imdb_id && filmImdb && e.imdb_id.toLowerCase() !== filmImdb))
    .filter(e => rankingYearsCompatible(e.year, film.year))
    .forEach(consider);

  return Array.from(byList.values()).sort((a, b) => a.short_label.localeCompare(b.short_label));
}

// ============================================================================
// URL builders
// ============================================================================

function buildAmazonBookUrl(title, author) {
  const query = [title, author].filter(Boolean).join(' ').trim();
  return `https://www.amazon.com/s?k=${encodeURIComponent(query)}&i=stripbooks`;
}

function getSpotifyAlbumId(spotifyId, spotifyUrl) {
  if (spotifyId) return spotifyId;
  if (!spotifyUrl) return '';
  const match = spotifyUrl.match(/spotify\.com\/album\/([a-zA-Z0-9]+)/);
  return match ? match[1] : '';
}

function buildSpotifyAppUrl(spotifyId, spotifyUrl) {
  const id = getSpotifyAlbumId(spotifyId, spotifyUrl);
  return id ? `spotify:album:${id}` : 'spotify:';
}

function buildSpotifyWebUrl(spotifyId, spotifyUrl) {
  const id = getSpotifyAlbumId(spotifyId, spotifyUrl);
  if (spotifyUrl) return spotifyUrl;
  return id ? `https://open.spotify.com/album/${id}` : 'https://open.spotify.com/';
}

function buildStreamingUrl(film, source) {
  const serviceName = (source?.name || source?.source_name || '').toLowerCase();
  if (serviceName.includes('kanopy')) {
    const baseUrl = 'https://www.kanopy.com/en/multcolib/video/';
    const candidates = [source?.web_url, source?.link, source?.url].filter(Boolean);
    let videoId = source?.video_id || source?.videoId || '';

    if (!videoId) {
      for (const candidate of candidates) {
        const match = candidate.match(/\/video\/(\d+)/) || candidate.match(/movie-(\d+)/);
        if (match) {
          videoId = match[1];
          break;
        }
      }
    }

    if (videoId) {
      return `${baseUrl}${videoId}`;
    }

    const title = (film && film.title) ? film.title : '';
    if (title) {
      return `https://www.kanopy.com/en/search?query=${encodeURIComponent(title)}`;
    }
    return 'https://www.kanopy.com/en/';
  }
  return source?.web_url || source?.link || '';
}

// ============================================================================
// Misc
// ============================================================================

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// Merge automatic + manual streaming sources, dropping duplicate source ids
function mergeStreamingSources(film) {
  const merged = [...(film.streaming_sources || []), ...(film.manual_streaming_sources || [])];
  const seen = new Set();
  return merged.filter(s => {
    const id = s.source_id || s.sourceId;
    if (id && seen.has(id)) return false;
    if (id) seen.add(id);
    return true;
  });
}

function sourceMatchesService(source, serviceIds) {
  return serviceIds.includes(source.source_id) || serviceIds.includes(source.sourceId);
}

// CommonJS export guard: `module` only exists under Node (tests); in the
// browser this file is a classic script and the functions are globals.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GENRE_BUCKETS,
    bucketsForGenres,
    escapeHtml,
    normalizeTitle,
    stripLeadingArticle,
    formatRuntime,
    formatServiceName,
    compareByTitle,
    compareByCreator,
    groupByYear,
    groupByTitle,
    groupByDateAdded,
    deduplicateBooks,
    parseDelimitedRows,
    mapRankingColumns,
    parseRankingCsv,
    buildRankingIndex,
    rankingYearsCompatible,
    matchFilmRankings,
    buildAmazonBookUrl,
    getSpotifyAlbumId,
    buildSpotifyAppUrl,
    buildSpotifyWebUrl,
    buildStreamingUrl,
    debounce,
    mergeStreamingSources,
    sourceMatchesService,
  };
}
