import { describe, it, expect } from 'vitest';
import {
  bucketsForGenres,
  escapeHtml,
  normalizeTitle,
  stripLeadingArticle,
  formatRuntime,
  formatServiceName,
  compareByTitle,
  groupByYear,
  groupByTitle,
  groupByDateAdded,
  deduplicateBooks,
  parseDelimitedRows,
  mapRankingColumns,
  parseRankingCsv,
  buildRankingIndex,
  matchFilmRankings,
  buildAmazonBookUrl,
  getSpotifyAlbumId,
  buildSpotifyAppUrl,
  buildSpotifyWebUrl,
  buildStreamingUrl,
  mergeStreamingSources,
} from '../src/shared.js';

describe('escapeHtml', () => {
  it('escapes all HTML-significant characters', () => {
    expect(escapeHtml(`<img src=x onerror="alert('xss')">&`))
      .toBe('&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;');
  });

  it('handles empty and nullish values', () => {
    expect(escapeHtml('')).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('stringifies non-string input', () => {
    expect(escapeHtml(2024)).toBe('2024');
  });
});

describe('normalizeTitle / stripLeadingArticle', () => {
  it('normalizes punctuation and case', () => {
    expect(normalizeTitle('The Good, the Bad & the Ugly!')).toBe('thegoodthebadtheugly');
  });

  it('strips leading articles only', () => {
    expect(stripLeadingArticle('The Godfather')).toBe('Godfather');
    expect(stripLeadingArticle('An American in Paris')).toBe('American in Paris');
    expect(stripLeadingArticle('A Clockwork Orange')).toBe('Clockwork Orange');
    expect(stripLeadingArticle('Another Round')).toBe('Another Round');
  });
});

describe('bucketsForGenres', () => {
  it('maps subgenres to buckets, first match wins', () => {
    expect([...bucketsForGenres(['east coast hip hop'])]).toEqual(['Hip-Hop']);
    expect([...bucketsForGenres(['indie rock', 'shoegaze'])]).toEqual(['Rock']);
    // "pop punk" hits Rock (punk) before the Pop catch-all
    expect([...bucketsForGenres(['pop punk'])]).toEqual(['Rock']);
    expect([...bucketsForGenres(['art pop'])]).toEqual(['Pop']);
  });

  it('handles missing genres', () => {
    expect(bucketsForGenres(null).size).toBe(0);
    expect(bucketsForGenres([]).size).toBe(0);
  });
});

describe('formatRuntime', () => {
  it('formats positive minutes', () => {
    expect(formatRuntime(142)).toBe('142 min');
    expect(formatRuntime('90')).toBe('90 min');
  });

  it('returns empty string for invalid values', () => {
    expect(formatRuntime(null)).toBe('');
    expect(formatRuntime(0)).toBe('');
    expect(formatRuntime('abc')).toBe('');
  });
});

describe('formatServiceName', () => {
  it('normalizes HBO Max variants', () => {
    expect(formatServiceName('Max')).toBe('HBO Max');
    expect(formatServiceName('HBO')).toBe('HBO Max');
    expect(formatServiceName('Netflix')).toBe('Netflix');
  });
});

describe('compareByTitle / grouping', () => {
  it('sorts ignoring leading articles', () => {
    const items = [
      { id: '1', title: 'The Zebra' },
      { id: '2', title: 'Apple' },
      { id: '3', title: 'A Banana' },
    ];
    const sorted = [...items].sort(compareByTitle);
    expect(sorted.map(i => i.title)).toEqual(['Apple', 'A Banana', 'The Zebra']);
  });

  it('groups by year descending with Unknown last', () => {
    const items = [
      { id: '1', title: 'Old', year: 1990 },
      { id: '2', title: 'New', year: 2024 },
      { id: '3', title: 'Mystery', year: null },
    ];
    const grouped = groupByYear(items);
    expect(grouped.map(g => g.year)).toEqual([2024, 1990, 'Unknown']);
  });

  it('groups by first letter with non-letters under #', () => {
    const items = [
      { id: '1', title: 'The Big Short' },
      { id: '2', title: '1917' },
      { id: '3', title: 'Arrival' },
    ];
    const grouped = groupByTitle(items);
    expect(grouped.map(g => g.year)).toEqual(['A', 'B', '#']);
  });

  it('groups by date added, newest first, missing dates last', () => {
    const items = [
      { id: '1', title: 'Older', date_added: '2024-01-01T00:00:00Z' },
      { id: '2', title: 'Newest', date_added: '2025-06-01T00:00:00Z' },
      { id: '3', title: 'Undated' },
    ];
    const [group] = groupByDateAdded(items);
    expect(group.year).toBe('Recently Added');
    expect(group.items.map(i => i.title)).toEqual(['Newest', 'Older', 'Undated']);
  });
});

describe('deduplicateBooks', () => {
  it('dedupes by normalized title + author across sources', () => {
    const books = [
      { title: 'Dune', author: 'Frank Herbert', source: 'openlibrary' },
      { title: 'DUNE!', author: 'Frank Herbert', source: 'googlebooks' },
      { title: 'Dune Messiah', author: 'Frank Herbert', source: 'googlebooks' },
    ];
    const deduped = deduplicateBooks(books);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].source).toBe('openlibrary');
  });
});

describe('parseDelimitedRows', () => {
  it('parses simple CSV with CRLF line endings', () => {
    expect(parseDelimitedRows('a,b\r\nc,d\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('handles quoted fields with embedded delimiters and quotes', () => {
    const rows = parseDelimitedRows('title,year\n"Good, Bad ""and"" Ugly",1966');
    expect(rows[1]).toEqual(['Good, Bad "and" Ugly', '1966']);
  });

  it('sniffs tab and semicolon delimiters', () => {
    expect(parseDelimitedRows('a\tb\tc\n1\t2\t3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
    expect(parseDelimitedRows('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('skips blank rows', () => {
    expect(parseDelimitedRows('a,b\n\n , \nc,d')).toEqual([['a', 'b'], ['c', 'd']]);
  });
});

describe('mapRankingColumns / parseRankingCsv', () => {
  it('maps columns from a header row', () => {
    const entries = parseRankingCsv('rank,title,year,imdb_id\n1,Jeanne Dielman,1975,tt0073198');
    expect(entries).toEqual([
      { title: 'Jeanne Dielman', rank: 1, year: 1975, imdb_id: 'tt0073198' },
    ]);
  });

  it('infers columns without a header row', () => {
    const csv = '1,Citizen Kane,1941\n2,Vertigo,1958\n3,2001: A Space Odyssey,1968';
    const entries = parseRankingCsv(csv);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toEqual({ title: 'Citizen Kane', rank: 1, year: 1941, imdb_id: null });
    expect(entries[2].title).toBe('2001: A Space Odyssey');
  });

  it('detects an IMDb id column without a header', () => {
    const cols = mapRankingColumns([
      ['1', 'Vertigo', 'tt0052357'],
      ['2', 'Psycho', 'tt0054215'],
    ]);
    expect(cols.hasHeader).toBe(false);
    expect(cols.imdb).toBe(2);
    expect(cols.title).toBe(1);
    expect(cols.rank).toBe(0);
  });

  it('strips rank decorations and extracts years from noisy fields', () => {
    const entries = parseRankingCsv('rank,title,year\n#5,Playtime,(1967)');
    expect(entries[0].rank).toBe(5);
    expect(entries[0].year).toBe(1967);
  });

  it('rejects files without a recognizable title column', () => {
    expect(() => parseRankingCsv('1,2\n3,4')).toThrow(/title column/);
  });

  it('skips rows with empty titles and lowercases imdb ids', () => {
    const entries = parseRankingCsv('title,imdb\nVertigo,TT0052357\n,tt99');
    expect(entries).toHaveLength(1);
    expect(entries[0].imdb_id).toBe('tt0052357');
  });
});

describe('buildRankingIndex / matchFilmRankings', () => {
  const entries = [
    { list_name: 'S&S', short_label: 'S&S', title: 'Vertigo', year: 1958, rank: 1, imdb_id: 'tt0052357' },
    { list_name: 'S&S', short_label: 'S&S', title: 'Citizen Kane', year: 1941, rank: 2, imdb_id: null },
    { list_name: 'TSPDT', short_label: 'TSPDT', title: 'Vertigo', year: 1958, rank: 4, imdb_id: 'tt0052357' },
    { list_name: 'S&S', short_label: 'S&S', title: 'Solaris', year: 1972, rank: 10, imdb_id: 'tt0069293' },
  ];
  const index = buildRankingIndex(entries);

  it('matches by imdb id across lists, one entry per list', () => {
    const film = { title: 'Vertigo', year: 1958, imdb_id: 'tt0052357' };
    const matches = matchFilmRankings(film, index);
    expect(matches.map(m => m.list_name).sort()).toEqual(['S&S', 'TSPDT']);
  });

  it('falls back to normalized title + year within ±1', () => {
    const film = { title: 'CITIZEN KANE!', year: 1942, imdb_id: null };
    expect(matchFilmRankings(film, index)).toHaveLength(1);

    const tooFar = { title: 'Citizen Kane', year: 1950, imdb_id: null };
    expect(matchFilmRankings(tooFar, index)).toHaveLength(0);
  });

  it('rejects a title match when imdb ids conflict', () => {
    // Steven Soderbergh's Solaris (2002 remake, different imdb id)
    const film = { title: 'Solaris', year: 1972, imdb_id: 'tt0307479' };
    expect(matchFilmRankings(film, index)).toHaveLength(0);
  });

  it('returns nothing for an empty index', () => {
    expect(matchFilmRankings({ title: 'Vertigo' }, buildRankingIndex([]))).toEqual([]);
  });
});

describe('URL builders', () => {
  it('builds Amazon book search URLs', () => {
    expect(buildAmazonBookUrl('Dune', 'Frank Herbert'))
      .toBe('https://www.amazon.com/s?k=Dune%20Frank%20Herbert&i=stripbooks');
  });

  it('extracts Spotify album ids from URLs when no id is stored', () => {
    expect(getSpotifyAlbumId('', 'https://open.spotify.com/album/abc123XYZ')).toBe('abc123XYZ');
    expect(getSpotifyAlbumId('direct', 'https://open.spotify.com/album/abc')).toBe('direct');
  });

  it('builds app and web URLs', () => {
    expect(buildSpotifyAppUrl('abc', '')).toBe('spotify:album:abc');
    expect(buildSpotifyAppUrl('', '')).toBe('spotify:');
    expect(buildSpotifyWebUrl('abc', '')).toBe('https://open.spotify.com/album/abc');
    expect(buildSpotifyWebUrl('abc', 'https://open.spotify.com/album/xyz'))
      .toBe('https://open.spotify.com/album/xyz');
  });

  it('builds Kanopy URLs from source metadata', () => {
    const film = { title: 'Playtime' };
    expect(buildStreamingUrl(film, { name: 'Kanopy', web_url: 'https://www.kanopy.com/en/product/video/123456' }))
      .toBe('https://www.kanopy.com/en/multcolib/video/123456');
    expect(buildStreamingUrl(film, { name: 'Kanopy' }))
      .toBe('https://www.kanopy.com/en/search?query=Playtime');
    expect(buildStreamingUrl(film, { name: 'Netflix', web_url: 'https://netflix.com/title/1' }))
      .toBe('https://netflix.com/title/1');
  });
});

describe('mergeStreamingSources', () => {
  it('merges automatic and manual sources, dropping duplicate ids', () => {
    const film = {
      streaming_sources: [{ source_id: 203, name: 'Netflix' }],
      manual_streaming_sources: [{ sourceId: 203, name: 'Netflix' }, { source_id: 26, name: 'Kanopy' }],
    };
    const merged = mergeStreamingSources(film);
    expect(merged).toHaveLength(2);
  });

  it('handles films with no sources', () => {
    expect(mergeStreamingSources({})).toEqual([]);
  });
});
