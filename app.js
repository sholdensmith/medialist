// MediaList - Unified Media Tracking App
// Combines album, film, and book tracking in one app
//
// Pure helpers (parsing, sorting, matching, escaping) live in src/shared.js,
// which is loaded before this file and unit-tested with Vitest.

// ============================================================================
// State & Configuration
// ============================================================================

let supabaseClient = null;
let mediaList = [];
let allTags = [];
let filmRankings = [];
let rankingIndex = { byImdb: new Map(), byTitle: new Map() };
let availableServices = [];
let selectedServices = [];
let spotifyToken = null;
let spotifyTokenExpiry = 0;

// Raw API results from the most recent searches, referenced by index from the
// delegated "Add" button handlers so no data is serialized into HTML.
const lastResults = {
  music: [],
  films: [],
  director: null, // { director, films }
  books: [],
};

const CONFIG_KEYS = [
  'supabase_url',
  'supabase_key',
  'spotify_client_id',
  'spotify_client_secret',
  'watchmode_key',
  'omdb_key',
  'tmdb_key',
  'selected_country',
  'selected_services'
];

const SERVICES_CACHE_KEY = 'watchmode_services_cache';
const SERVICES_CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // Watchmode's source list rarely changes

// ============================================================================
// DOM Elements
// ============================================================================

const elements = {
  setupScreen: document.getElementById('setup-screen'),
  mainApp: document.getElementById('main-app'),
  settingsBtn: document.getElementById('settings-btn'),
  settingsModal: document.getElementById('settings-modal'),
  tabs: document.querySelectorAll('.tab'),
  tabContents: document.querySelectorAll('.tab-content'),

  // Music
  musicSearch: document.getElementById('music-search'),
  musicSearchBtn: document.getElementById('music-search-btn'),
  musicSearchClear: document.getElementById('music-search-clear'),
  musicSearchResults: document.getElementById('music-search-results'),
  musicList: document.getElementById('music-list'),
  musicEmpty: document.getElementById('music-empty'),
  musicSort: document.getElementById('music-sort'),
  musicFilter: document.getElementById('music-filter'),
  musicGenreFilter: document.getElementById('music-genre-filter'),

  // Films
  filmsSearch: document.getElementById('films-search'),
  filmsSearchMode: document.getElementById('films-search-mode'),
  filmsSearchBtn: document.getElementById('films-search-btn'),
  filmsSearchClear: document.getElementById('films-search-clear'),
  filmsSearchResults: document.getElementById('films-search-results'),
  filmsList: document.getElementById('films-list'),
  filmsEmpty: document.getElementById('films-empty'),
  filmsFilter: document.getElementById('films-filter'),
  filmsTypeFilter: document.getElementById('films-type-filter'),
  filmsServiceFilter: document.getElementById('films-service-filter'),
  filmsStreamableFilter: document.getElementById('films-streamable-filter'),
  filmsLibraryFilter: document.getElementById('films-library-filter'),
  filmsUnavailableFilter: document.getElementById('films-unavailable-filter'),
  filmsSeenFilter: document.getElementById('films-seen-filter'),
  filmsRankingFilter: document.getElementById('films-ranking-filter'),
  filmsSort: document.getElementById('films-sort'),

  // Books
  booksSearch: document.getElementById('books-search'),
  booksSearchBtn: document.getElementById('books-search-btn'),
  booksSearchClear: document.getElementById('books-search-clear'),
  booksSearchResults: document.getElementById('books-search-results'),
  booksList: document.getElementById('books-list'),
  booksEmpty: document.getElementById('books-empty'),
  booksStatusFilter: document.getElementById('books-status-filter'),
  booksTypeFilter: document.getElementById('books-type-filter'),
  booksTagFilter: document.getElementById('books-tag-filter'),
  booksCurrentlyReading: document.getElementById('books-currently-reading'),
  booksSort: document.getElementById('books-sort'),
  booksFilter: document.getElementById('books-filter'),
};

const PERSISTED_FILTER_IDS = [
  'music-sort', 'music-filter', 'music-genre-filter',
  'films-search-mode', 'films-filter', 'films-type-filter', 'films-service-filter',
  'films-streamable-filter', 'films-library-filter', 'films-unavailable-filter',
  'films-seen-filter', 'films-ranking-filter', 'films-sort',
  'books-status-filter', 'books-type-filter', 'books-tag-filter', 'books-sort', 'books-filter',
];

function restoreFilter(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const saved = localStorage.getItem(`filter_${id}`);
  if (saved === null) return;
  if (el.type === 'checkbox') el.checked = saved === 'true';
  else el.value = saved;
}

function restoreAllFilters() {
  PERSISTED_FILTER_IDS.forEach(restoreFilter);
}

function setupFilterPersistence() {
  PERSISTED_FILTER_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const event = (el.tagName === 'INPUT' && el.type === 'text') ? 'input' : 'change';
    el.addEventListener(event, () => {
      const value = el.type === 'checkbox' ? String(el.checked) : el.value;
      localStorage.setItem(`filter_${id}`, value);
    });
  });
}

// ============================================================================
// Initialization
// ============================================================================

document.addEventListener('DOMContentLoaded', init);

async function init() {
  registerServiceWorker();

  // Check if setup is needed
  const supabaseUrl = localStorage.getItem('supabase_url');
  const supabaseKey = localStorage.getItem('supabase_key');

  if (!supabaseUrl || !supabaseKey) {
    showSetupScreen();
    return;
  }

  // Validate URL format before trying to connect
  try {
    new URL(supabaseUrl);
  } catch {
    console.error('Invalid Supabase URL, clearing and showing setup');
    localStorage.removeItem('supabase_url');
    localStorage.removeItem('supabase_key');
    showSetupScreen();
    return;
  }

  // Initialize Supabase
  try {
    supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);
    await loadAllData();
    showMainApp();
  } catch (error) {
    console.error('Failed to initialize:', error);
    localStorage.removeItem('supabase_url');
    localStorage.removeItem('supabase_key');
    showSetupScreen();
  }
}

function registerServiceWorker() {
  // Skip on file:// where service workers aren't available
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  navigator.serviceWorker.register('sw.js').catch(error => {
    console.warn('Service worker registration failed:', error);
  });
}

function showSetupScreen() {
  elements.setupScreen.classList.remove('hidden');
  elements.mainApp.classList.add('hidden');

  // Pre-fill with existing values
  CONFIG_KEYS.forEach(key => {
    const input = document.getElementById(`setup-${key.replace(/_/g, '-')}`);
    if (input) {
      input.value = localStorage.getItem(key) || '';
    }
  });

  document.getElementById('setup-save-btn').addEventListener('click', saveSetup);
}

function saveSetup() {
  const url = document.getElementById('setup-supabase-url').value.trim();
  const key = document.getElementById('setup-supabase-key').value.trim();

  if (!url || !key) {
    showAlertDialog('Supabase URL and Key are required');
    return;
  }

  localStorage.setItem('supabase_url', url);
  localStorage.setItem('supabase_key', key);
  localStorage.setItem('spotify_client_id', document.getElementById('setup-spotify-client-id').value.trim());
  localStorage.setItem('spotify_client_secret', document.getElementById('setup-spotify-client-secret').value.trim());
  localStorage.setItem('watchmode_key', document.getElementById('setup-watchmode-key').value.trim());
  localStorage.setItem('omdb_key', document.getElementById('setup-omdb-key').value.trim());
  localStorage.setItem('tmdb_key', document.getElementById('setup-tmdb-key').value.trim());

  location.reload();
}

function showMainApp() {
  elements.setupScreen.classList.add('hidden');
  elements.mainApp.classList.remove('hidden');

  setupEventListeners();
  restoreAllFilters();
  renderAll();
  // Dynamic filter options are populated by renderAll; re-restore now that they exist.
  restoreFilter('books-tag-filter');
  renderBooks();
  restoreFilter('music-genre-filter');
  renderMusic();
  restoreFilter('films-ranking-filter');
  renderFilms();

  const savedTab = localStorage.getItem('active_tab');
  if (savedTab) switchTab(savedTab);

  const savedScroll = Number(localStorage.getItem('scroll_y')) || 0;
  if (savedScroll > 0) {
    requestAnimationFrame(() => window.scrollTo(0, savedScroll));
  }
}

function setupEventListeners() {
  setupFilterPersistence();
  setupDelegatedHandlers();

  // Tab switching
  elements.tabs.forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  // Settings
  elements.settingsBtn.addEventListener('click', openSettings);
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.close).classList.add('hidden');
    });
  });

  // Music
  elements.musicSearchBtn.addEventListener('click', searchMusic);
  elements.musicSearch.addEventListener('keypress', e => {
    if (e.key === 'Enter') searchMusic();
  });
  elements.musicSearch.addEventListener('input', e => {
    elements.musicSearchClear.classList.toggle('hidden', !e.target.value);
  });
  elements.musicSearchClear.addEventListener('click', () => {
    elements.musicSearch.value = '';
    elements.musicSearchClear.classList.add('hidden');
    elements.musicSearchResults.classList.add('hidden');
    elements.musicSearch.focus();
  });
  elements.musicSort.addEventListener('change', renderMusic);
  elements.musicFilter.addEventListener('input', debounce(renderMusic, 150));
  elements.musicGenreFilter.addEventListener('change', renderMusic);

  // Films
  elements.filmsSearchBtn.addEventListener('click', searchFilms);
  elements.filmsSearch.addEventListener('keypress', e => {
    if (e.key === 'Enter') searchFilms();
  });
  elements.filmsSearch.addEventListener('input', e => {
    elements.filmsSearchClear.classList.toggle('hidden', !e.target.value);
  });
  elements.filmsSearchClear.addEventListener('click', () => {
    elements.filmsSearch.value = '';
    elements.filmsSearchClear.classList.add('hidden');
    elements.filmsSearchResults.classList.add('hidden');
    elements.filmsSearch.focus();
  });
  elements.filmsSearchMode.addEventListener('change', () => {
    elements.filmsSearch.placeholder = elements.filmsSearchMode.value === 'director'
      ? 'Search by director name...'
      : 'Search for films...';
  });
  elements.filmsTypeFilter.addEventListener('change', renderFilms);
  elements.filmsServiceFilter.addEventListener('change', renderFilms);
  elements.filmsStreamableFilter.addEventListener('change', renderFilms);
  elements.filmsLibraryFilter.addEventListener('change', renderFilms);
  elements.filmsUnavailableFilter.addEventListener('change', renderFilms);
  elements.filmsSeenFilter.addEventListener('change', renderFilms);
  elements.filmsRankingFilter.addEventListener('change', renderFilms);
  elements.filmsSort.addEventListener('change', renderFilms);
  elements.filmsFilter.addEventListener('input', debounce(renderFilms, 150));

  // Books
  elements.booksSearchBtn.addEventListener('click', searchBooks);
  elements.booksSearch.addEventListener('keypress', e => {
    if (e.key === 'Enter') searchBooks();
  });
  elements.booksSearch.addEventListener('input', e => {
    elements.booksSearchClear.classList.toggle('hidden', !e.target.value);
  });
  elements.booksSearchClear.addEventListener('click', () => {
    elements.booksSearch.value = '';
    elements.booksSearchClear.classList.add('hidden');
    elements.booksSearchResults.classList.add('hidden');
    elements.booksSearch.focus();
  });
  elements.booksStatusFilter.addEventListener('change', renderBooks);
  elements.booksTypeFilter.addEventListener('change', renderBooks);
  elements.booksTagFilter.addEventListener('change', renderBooks);
  elements.booksSort.addEventListener('change', renderBooks);
  elements.booksFilter.addEventListener('input', debounce(renderBooks, 150));

  // Modal close on backdrop click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', e => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });

  // Escape key closes modals
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
    }
  });

  // Settings modal buttons
  document.getElementById('settings-save-keys').addEventListener('click', saveSettings);
  document.getElementById('export-data-btn').addEventListener('click', exportData);
  document.getElementById('import-data-input').addEventListener('change', importData);
  document.getElementById('ranking-csv-input').addEventListener('change', importRankingCsv);
  document.getElementById('backfill-genres-btn').addEventListener('click', backfillAlbumGenres);

  // Back to top button
  const backToTopBtn = document.getElementById('back-to-top');
  let scrollSavePending = false;
  window.addEventListener('scroll', () => {
    if (window.scrollY > 300) {
      backToTopBtn.classList.remove('hidden');
    } else {
      backToTopBtn.classList.add('hidden');
    }
    if (!scrollSavePending) {
      scrollSavePending = true;
      requestAnimationFrame(() => {
        localStorage.setItem('scroll_y', String(window.scrollY));
        scrollSavePending = false;
      });
    }
  });
  backToTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

// ============================================================================
// Delegated event handling
//
// Dynamic content (cards, search results, modals) never carries inline
// handlers. Elements declare a data-action and the handlers below look the
// item up in state — nothing user- or API-controlled is executed as code.
// ============================================================================

const clickActions = {
  'close-results': el => {
    const results = el.closest('.search-results');
    if (results) results.classList.add('hidden');
  },
  'jump-to': el => scrollToItem(el.dataset.itemId),
  'add-album': el => addAlbum(lastResults.music[Number(el.dataset.index)]),
  'spotify-open': el => openSpotifyLink(el.dataset.spotifyId, el.dataset.webUrl),
  'add-film': el => addFilm(lastResults.films[Number(el.dataset.index)]),
  'add-film-tmdb': el => {
    if (!lastResults.director) return;
    addFilmFromTmdb(lastResults.director.films[Number(el.dataset.index)], lastResults.director.director);
  },
  'add-book': el => addBook(lastResults.books[Number(el.dataset.index)]),
  'remove-media': el => removeMedia(el.dataset.itemId, el.dataset.tab),
  'toggle-seen': el => toggleFilmFlag(el.dataset.itemId, 'seen'),
  'toggle-library': el => toggleFilmFlag(el.dataset.itemId, 'in_library'),
  'refresh-sources': el => refreshFilmSources(el.dataset.itemId),
  'open-book-modal': el => openBookModal(el.dataset.itemId),
  'open-media-modal': el => openMediaModal(el.dataset.itemId),
  'add-book-tag': el => addBookTag(el.dataset.itemId),
  'remove-book-tag': el => removeBookTag(el.dataset.itemId, el.dataset.tag),
  'delete-global-tag': el => deleteGlobalTag(el.dataset.tag),
  'delete-ranking-list': el => deleteRankingList(el.dataset.name),
};

const changeActions = {
  'book-field': el => updateBookField(el.dataset.itemId, el.dataset.field, readFieldValue(el)),
  'media-field': el => updateMediaField(el.dataset.itemId, el.dataset.field, readFieldValue(el)),
  'toggle-service': el => toggleService(Number(el.value)),
};

function readFieldValue(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.dataset.field === 'is_fiction') {
    return el.value === 'true' ? true : el.value === 'false' ? false : null;
  }
  if (el.dataset.field === 'rating') {
    return el.value === '' ? null : parseInt(el.value, 10);
  }
  return el.value;
}

function setupDelegatedHandlers() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const handler = clickActions[el.dataset.action];
    if (!handler) return;
    if (el.tagName === 'A') e.preventDefault();
    handler(el, e);
  });

  document.addEventListener('change', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const handler = changeActions[el.dataset.action];
    if (handler) handler(el, e);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input[data-action="new-tag-input"]')) {
      e.preventDefault();
      addBookTag(e.target.dataset.itemId);
    }
  });
}

function switchTab(tabName) {
  localStorage.setItem('active_tab', tabName);
  elements.tabs.forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  elements.tabContents.forEach(content => {
    content.classList.toggle('active', content.id === `${tabName}-tab`);
    content.classList.toggle('hidden', content.id !== `${tabName}-tab`);
  });
}

// ============================================================================
// Data Storage (Supabase)
// ============================================================================

async function loadAllData() {
  try {
    // Supabase caps results at 1000 rows by default, so paginate.
    // `id` is a unique tiebreaker: paging over `year` alone can skip or
    // duplicate rows when many share a year.
    let allData = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data, error } = await supabaseClient
        .from('medialist')
        .select('*')
        .order('year', { ascending: false, nullsFirst: true })
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) throw error;
      allData = allData.concat(data || []);
      if (!data || data.length < pageSize) break;
      from += pageSize;
    }

    mediaList = allData;
    recomputeTags();

    // Load selected services
    selectedServices = JSON.parse(localStorage.getItem('selected_services') || '[]');

  } catch (error) {
    console.error('Error loading data:', error);
    mediaList = [];
  }

  await loadFilmRankings();
}

function recomputeTags() {
  const tagSet = new Set();
  mediaList.filter(m => m.type === 'book').forEach(book => {
    (book.tags || []).forEach(tag => tagSet.add(tag));
  });
  allTags = Array.from(tagSet).sort();
}

async function loadFilmRankings() {
  try {
    let allRankings = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data, error } = await supabaseClient
        .from('film_rankings')
        .select('*')
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) throw error;
      allRankings = allRankings.concat(data || []);
      if (!data || data.length < pageSize) break;
      from += pageSize;
    }
    filmRankings = allRankings;
  } catch (error) {
    // Table may not exist yet; rankings are optional (see SETUP.md)
    console.warn('Film rankings unavailable:', error.message);
    filmRankings = [];
  }
  rankingIndex = buildRankingIndex(filmRankings);
}

function getFilmRankings(film) {
  return matchFilmRankings(film, rankingIndex);
}

function resortMediaList() {
  mediaList.sort((a, b) => {
    if (a.year === null && b.year === null) return 0;
    if (a.year === null) return 1;
    if (b.year === null) return -1;
    return b.year - a.year;
  });
}

async function saveItem(item) {
  try {
    const { error } = await supabaseClient
      .from('medialist')
      .upsert(item);

    if (error) throw error;

    // Update local state
    const index = mediaList.findIndex(m => m.id === item.id);
    if (index >= 0) {
      mediaList[index] = item;
    } else {
      mediaList.push(item);
      resortMediaList();
    }

  } catch (error) {
    console.error('Error saving item:', error);
    throw error;
  }
}

// Bulk upsert in chunks. PostgREST requires uniform keys per request, so
// items are grouped by type and padded with nulls before chunking.
async function saveItemsBatch(items) {
  const byType = new Map();
  items.forEach(item => {
    const key = item.type || 'unknown';
    if (!byType.has(key)) byType.set(key, []);
    byType.get(key).push(item);
  });

  for (const group of byType.values()) {
    const keys = new Set();
    group.forEach(item => Object.keys(item).forEach(k => keys.add(k)));
    const uniform = group.map(item => {
      const row = {};
      keys.forEach(k => { row[k] = item[k] === undefined ? null : item[k]; });
      return row;
    });

    for (let i = 0; i < uniform.length; i += 500) {
      const { error } = await supabaseClient
        .from('medialist')
        .upsert(uniform.slice(i, i + 500));
      if (error) throw error;
    }
  }
}

async function deleteItem(id) {
  try {
    const { error } = await supabaseClient
      .from('medialist')
      .delete()
      .eq('id', id);

    if (error) throw error;

    mediaList = mediaList.filter(m => m.id !== id);

  } catch (error) {
    console.error('Error deleting item:', error);
    throw error;
  }
}

// ============================================================================
// Rendering
// ============================================================================

function renderAll() {
  renderMusic();
  renderFilms();
  renderBooks();
  populateFilters();
}

function populateFilters() {
  // Populate book tag filter
  elements.booksTagFilter.innerHTML = '<option value="">All Tags</option>' +
    allTags.map(tag => `<option value="${escapeHtml(tag)}">${escapeHtml(tag)}</option>`).join('');

  // Populate film service filter
  loadStreamingServices();

  // Populate film ranking list filter
  populateRankingFilter();
}

// ============================================================================
// Music Module
// ============================================================================

async function getSpotifyToken() {
  if (spotifyToken && Date.now() < spotifyTokenExpiry) {
    return spotifyToken;
  }

  // Try the Netlify function first: it needs no credentials in the browser
  try {
    const response = await fetch('/.netlify/functions/spotify-token');
    if (response.ok) {
      const data = await response.json();
      spotifyToken = data.access_token;
      spotifyTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
      return spotifyToken;
    }
  } catch {
    // Netlify function not available, fall back to direct auth
  }

  // Direct auth (dev fallback; requires credentials entered in Settings)
  const clientId = localStorage.getItem('spotify_client_id');
  const clientSecret = localStorage.getItem('spotify_client_secret');

  if (!clientId || !clientSecret) {
    throw new Error('Spotify is not configured. Set SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET in Netlify, or enter credentials in Settings for local use.');
  }

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${btoa(`${clientId}:${clientSecret}`)}`
    },
    body: 'grant_type=client_credentials'
  });

  if (!response.ok) {
    throw new Error('Failed to get Spotify token');
  }

  const data = await response.json();
  spotifyToken = data.access_token;
  spotifyTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  return spotifyToken;
}

async function spotifyFetch(path) {
  const token = await getSpotifyToken();
  const response = await fetch(`https://api.spotify.com/v1${path}`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  if (!response.ok) throw new Error(`Spotify ${path} ${response.status}`);
  return response.json();
}

async function fetchArtistGenres(artistId) {
  if (!artistId) return [];
  try {
    const data = await spotifyFetch(`/artists/${encodeURIComponent(artistId)}`);
    return data.genres || [];
  } catch (error) {
    console.error('Failed to fetch artist genres:', error);
    return [];
  }
}

async function searchMusic() {
  const query = elements.musicSearch.value.trim();
  if (!query) return;

  elements.musicSearchResults.innerHTML = '<div class="loading">Searching</div>';
  elements.musicSearchResults.classList.remove('hidden');

  try {
    const data = await spotifyFetch(`/search?q=${encodeURIComponent(query)}&type=album&limit=12`);
    displayMusicSearchResults(data.albums.items);

  } catch (error) {
    console.error('Music search error:', error);
    elements.musicSearchResults.innerHTML = `<p style="color: var(--accent);">Search failed: ${escapeHtml(error.message)}</p>`;
  }
}

function displayMusicSearchResults(albums) {
  lastResults.music = albums;

  if (albums.length === 0) {
    elements.musicSearchResults.innerHTML = '<p>No albums found</p>';
    return;
  }

  const existingIds = new Set(mediaList.filter(m => m.type === 'album').map(m => m.spotify_id));

  elements.musicSearchResults.innerHTML = `
    <h3>Search Results <button class="close-btn" data-action="close-results">&times;</button></h3>
    ${albums.map((album, index) => {
      const year = album.release_date ? parseInt(album.release_date.substring(0, 4)) : null;
      const isAdded = existingIds.has(album.id);
      const coverUrl = album.images?.[0]?.url || '';
      const spotifyWebUrl = buildSpotifyWebUrl(album.id, album.external_urls?.spotify);

      return `
        <div class="search-result-item">
          <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(album.name)}" onerror="this.style.display='none'">
          <div class="info">
            <div class="title">${escapeHtml(album.name)}</div>
            <div class="meta">${escapeHtml(album.artists?.[0]?.name || 'Unknown')} ${year ? `(${year})` : ''}</div>
          </div>
          <div class="actions">
            ${isAdded
              ? `<span class="added-indicator" data-action="jump-to" data-item-id="spotify:album:${escapeHtml(album.id)}" title="Jump to item">Added</span>`
              : `<button class="btn btn-small btn-success" data-action="add-album" data-index="${index}">Add</button>`
            }
            <a href="${escapeHtml(spotifyWebUrl)}" target="_blank" class="btn btn-small btn-secondary" data-action="spotify-open" data-spotify-id="${escapeHtml(album.id)}" data-web-url="${escapeHtml(spotifyWebUrl)}">Spotify</a>
          </div>
        </div>
      `;
    }).join('')}
  `;
}

async function addAlbum(album) {
  if (!album) return;

  const year = album.release_date ? parseInt(album.release_date.substring(0, 4)) : null;
  const genres = await fetchArtistGenres(album.artists?.[0]?.id || '');
  const item = {
    id: `spotify:album:${album.id}`,
    type: 'album',
    title: album.name,
    creator: album.artists?.[0]?.name || 'Unknown',
    year,
    image_url: album.images?.[0]?.url || '',
    external_url: album.external_urls?.spotify || '',
    external_id: album.id,
    spotify_id: album.id,
    spotify_url: album.external_urls?.spotify || '',
    genres,
    date_added: new Date().toISOString()
  };

  try {
    await saveItem(item);
    renderMusic();
    // Re-render cached results so the button flips to "Added" (no new API call)
    displayMusicSearchResults(lastResults.music);
  } catch (error) {
    showAlertDialog('Failed to add album: ' + error.message);
  }
}

async function backfillAlbumGenres() {
  const btn = document.getElementById('backfill-genres-btn');
  const status = document.getElementById('backfill-genres-status');
  const albums = mediaList.filter(m => m.type === 'album' && (!Array.isArray(m.genres) || m.genres.length === 0));
  if (albums.length === 0) {
    status.textContent = 'All albums already have genres.';
    return;
  }

  btn.disabled = true;
  status.textContent = `Fetching album details for ${albums.length} albums...`;

  try {
    const artistByAlbum = new Map();
    for (let i = 0; i < albums.length; i += 20) {
      const batch = albums.slice(i, i + 20).map(a => a.spotify_id).filter(Boolean);
      if (batch.length === 0) continue;
      const data = await spotifyFetch(`/albums?ids=${batch.join(',')}`);
      (data.albums || []).forEach(a => {
        const primary = a?.artists?.[0]?.id;
        if (a && primary) artistByAlbum.set(a.id, primary);
      });
      status.textContent = `Fetched albums ${Math.min(i + 20, albums.length)}/${albums.length}`;
    }

    const uniqueArtists = [...new Set(artistByAlbum.values())];
    status.textContent = `Fetching genres for ${uniqueArtists.length} artists...`;

    const genresByArtist = new Map();
    for (let i = 0; i < uniqueArtists.length; i += 50) {
      const batch = uniqueArtists.slice(i, i + 50);
      const data = await spotifyFetch(`/artists?ids=${batch.join(',')}`);
      (data.artists || []).forEach(a => {
        if (a) genresByArtist.set(a.id, a.genres || []);
      });
    }

    let saved = 0;
    for (const album of albums) {
      const artistId = artistByAlbum.get(album.spotify_id);
      album.genres = artistId ? (genresByArtist.get(artistId) || []) : [];
      await saveItem(album);
      saved++;
      if (saved % 10 === 0 || saved === albums.length) {
        status.textContent = `Saved ${saved}/${albums.length}`;
      }
    }

    status.textContent = `Done. Updated ${albums.length} albums.`;
    renderMusic();
  } catch (error) {
    console.error('Backfill failed:', error);
    status.textContent = `Error: ${error.message}`;
  } finally {
    btn.disabled = false;
  }
}

function populateMusicGenreFilter(albums) {
  const select = elements.musicGenreFilter;
  if (!select) return;
  const present = new Set();
  albums.forEach(a => bucketsForGenres(a.genres).forEach(b => present.add(b)));
  const ordered = GENRE_BUCKETS.map(b => b.name).filter(n => present.has(n));
  const current = select.value;
  select.innerHTML = '<option value="">All Genres</option>' +
    ordered.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  if (ordered.includes(current)) select.value = current;
}

function renderMusic() {
  let albums = mediaList.filter(m => m.type === 'album');

  populateMusicGenreFilter(albums);

  const filterQuery = (elements.musicFilter?.value || '').trim().toLowerCase();
  if (filterQuery) {
    albums = albums.filter(a =>
      a.title.toLowerCase().includes(filterQuery) ||
      (a.creator || '').toLowerCase().includes(filterQuery)
    );
  }

  const genreBucket = elements.musicGenreFilter?.value || '';
  if (genreBucket) {
    albums = albums.filter(a => bucketsForGenres(a.genres).has(genreBucket));
  }

  if (albums.length === 0) {
    elements.musicList.innerHTML = '';
    elements.musicEmpty.classList.remove('hidden');
    return;
  }

  elements.musicEmpty.classList.add('hidden');

  // Group by selected sort method
  const sortBy = elements.musicSort.value;
  const grouped = sortBy === 'added'
    ? groupByDateAdded(albums)
    : sortBy === 'title'
      ? groupByTitle(albums, compareByCreator)
      : groupByYear(albums, compareByCreator);

  elements.musicList.innerHTML = grouped.map(({ year, items }) => `
    <div class="year-header">${escapeHtml(String(year || 'Unknown Year'))}</div>
    ${items.map(album => {
      const spotifyWebUrl = buildSpotifyWebUrl(album.spotify_id, album.spotify_url || album.external_url);
      const titleText = escapeHtml(album.title);
      const creatorText = escapeHtml(album.creator);
      const itemIdAttr = escapeHtml(album.id);
      return `
      <div class="media-card" data-item-id="${itemIdAttr}">
        <button class="poster-button" data-action="open-media-modal" data-item-id="${itemIdAttr}" title="View details">
          ${album.image_url
            ? `<img class="poster" src="${escapeHtml(album.image_url)}" alt="${titleText}">`
            : '<div class="poster-placeholder">🎵</div>'
          }
        </button>
        <div class="card-body">
          <div class="card-title" title="${titleText}">${titleText}</div>
          <div class="card-meta">
            <span>${creatorText}</span>
            ${album.year ? `<span>${album.year}</span>` : ''}
          </div>
          ${album.rating ? `<div class="card-flags"><span class="rating-badge">★ ${album.rating}</span></div>` : ''}
          <div class="card-actions">
            <a href="${escapeHtml(spotifyWebUrl)}" target="_blank" class="btn btn-secondary" data-action="spotify-open" data-spotify-id="${escapeHtml(album.spotify_id || '')}" data-web-url="${escapeHtml(spotifyWebUrl)}">Spotify</a>
            <button class="btn-remove" data-action="remove-media" data-item-id="${itemIdAttr}" data-tab="music" title="Remove">&times;</button>
          </div>
        </div>
      </div>
    `;
    }).join('')}
  `).join('');
}

// ============================================================================
// Films Module
// ============================================================================

async function loadStreamingServices() {
  const watchmodeKey = localStorage.getItem('watchmode_key');
  if (!watchmodeKey || availableServices.length > 0) return;

  // The source list barely changes; cache it to save Watchmode quota
  try {
    const cached = JSON.parse(localStorage.getItem(SERVICES_CACHE_KEY) || 'null');
    if (cached && Array.isArray(cached.services) && Date.now() - cached.ts < SERVICES_CACHE_TTL) {
      availableServices = cached.services;
      populateServiceFilter();
      restoreFilter('films-service-filter');
      renderFilms();
      return;
    }
  } catch {
    // Bad cache, refetch
  }

  try {
    const response = await fetch(`https://api.watchmode.com/v1/sources/?apiKey=${watchmodeKey}`);
    if (response.ok) {
      availableServices = await response.json();
      localStorage.setItem(SERVICES_CACHE_KEY, JSON.stringify({ ts: Date.now(), services: availableServices }));
      populateServiceFilter();
      restoreFilter('films-service-filter');
      renderFilms();
    }
  } catch (error) {
    console.error('Failed to load streaming services:', error);
  }
}

function populateServiceFilter() {
  const filter = elements.filmsServiceFilter;
  let options = '<option value="">All Services</option>';

  // Only show user's selected services in filter
  if (selectedServices.length > 0) {
    selectedServices.forEach(serviceId => {
      const service = availableServices.find(s => s.id === serviceId);
      if (service) {
        options += `<option value="${service.id}">${escapeHtml(formatServiceName(service.name))}</option>`;
      }
    });
  } else {
    // Fallback to popular services if none selected
    const popular = ['Netflix', 'Amazon Prime Video', 'Hulu', 'Disney+', 'Max', 'Apple TV+', 'Peacock', 'Paramount+', 'Criterion Channel', 'Kanopy'];
    popular.forEach(name => {
      const service = availableServices.find(s => s.name === name);
      if (service) {
        options += `<option value="${service.id}">${escapeHtml(formatServiceName(service.name))}</option>`;
      }
    });
  }

  filter.innerHTML = options;
}

function populateServicesSettings() {
  const container = document.getElementById('streaming-services-list');
  if (!container) return;

  if (availableServices.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary)">Loading services... (requires Watchmode API key)</p>';
    return;
  }

  // Prioritize common subscription services, then show all others
  const priorityNames = [
    'Netflix', 'Amazon Prime Video', 'Hulu', 'Disney+', 'Max', 'Apple TV+',
    'Peacock', 'Paramount+', 'Criterion Channel', 'Kanopy', 'Hoopla',
    'Tubi', 'Pluto TV', 'Mubi', 'Shudder', 'AMC+', 'Starz', 'Showtime',
    'BritBox', 'Acorn TV', 'MGM+', 'Cinemax', 'Fandor', 'Cohen Media',
    'Kino Now', 'OVID', 'Flix Premiere', 'Dekkoo', 'Arrow', 'Sundance Now'
  ];

  // Get priority services first
  const priorityServices = priorityNames
    .map(name => availableServices.find(s => s.name === name))
    .filter(Boolean);

  // Get remaining subscription/free services not in priority list
  const otherServices = availableServices
    .filter(s => !priorityNames.includes(s.name) && (s.type === 'sub' || s.type === 'free'))
    .sort((a, b) => a.name.localeCompare(b.name));

  const allServices = [...priorityServices, ...otherServices];

  container.innerHTML = allServices.map(service => {
    const checked = selectedServices.includes(service.id) ? 'checked' : '';
    return `
      <label class="service-checkbox">
        <input type="checkbox" value="${service.id}" ${checked} data-action="toggle-service">
        ${escapeHtml(formatServiceName(service.name))}
      </label>
    `;
  }).join('');
}

function toggleService(serviceId) {
  if (selectedServices.includes(serviceId)) {
    selectedServices = selectedServices.filter(id => id !== serviceId);
  } else {
    selectedServices.push(serviceId);
  }
  localStorage.setItem('selected_services', JSON.stringify(selectedServices));
  populateServiceFilter();
}

async function searchFilms() {
  const query = elements.filmsSearch.value.trim();
  if (!query) return;

  const mode = elements.filmsSearchMode.value;
  if (mode === 'director') {
    await searchFilmsByDirector(query);
  } else {
    await searchFilmsByTitle(query);
  }
}

async function searchFilmsByTitle(query) {
  const watchmodeKey = localStorage.getItem('watchmode_key');
  if (!watchmodeKey) {
    showAlertDialog('Watchmode API key not configured');
    return;
  }

  elements.filmsSearchResults.innerHTML = '<div class="loading">Searching</div>';
  elements.filmsSearchResults.classList.remove('hidden');

  try {
    const response = await fetch(
      `https://api.watchmode.com/v1/autocomplete-search/?apiKey=${watchmodeKey}&search_value=${encodeURIComponent(query)}&search_type=2`
    );

    if (!response.ok) throw new Error('Search failed');

    const data = await response.json();
    displayFilmSearchResults((data.results || []).slice(0, 12));

  } catch (error) {
    console.error('Film search error:', error);
    elements.filmsSearchResults.innerHTML = `<p style="color: var(--accent);">Search failed: ${escapeHtml(error.message)}</p>`;
  }
}

async function searchFilmsByDirector(query) {
  const tmdbKey = localStorage.getItem('tmdb_key');
  if (!tmdbKey) {
    showAlertDialog('TMDB API key not configured. Add it in Settings to search by director.');
    return;
  }

  elements.filmsSearchResults.innerHTML = '<div class="loading">Searching directors</div>';
  elements.filmsSearchResults.classList.remove('hidden');

  try {
    const personRes = await fetch(
      `https://api.themoviedb.org/3/search/person?query=${encodeURIComponent(query)}&language=en-US&page=1`,
      { headers: { 'Authorization': `Bearer ${tmdbKey}` } }
    );

    if (!personRes.ok) throw new Error('TMDB person search failed');

    const personData = await personRes.json();
    const directors = (personData.results || []).filter(
      p => p.known_for_department === 'Directing'
    );

    if (directors.length === 0) {
      elements.filmsSearchResults.innerHTML = personData.results?.length > 0
        ? '<p>No directors found matching that name. Try a title search instead.</p>'
        : '<p>No results found</p>';
      return;
    }

    const director = directors[0];

    const creditsRes = await fetch(
      `https://api.themoviedb.org/3/person/${director.id}/movie_credits?language=en-US`,
      { headers: { 'Authorization': `Bearer ${tmdbKey}` } }
    );

    if (!creditsRes.ok) throw new Error('Failed to fetch filmography');

    const creditsData = await creditsRes.json();
    const directedFilms = (creditsData.crew || [])
      .filter(c => c.job === 'Director')
      .sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''))
      .slice(0, 30);

    displayDirectorSearchResults(director, directedFilms);

  } catch (error) {
    console.error('Director search error:', error);
    elements.filmsSearchResults.innerHTML = `<p style="color: var(--accent);">Director search failed: ${escapeHtml(error.message)}</p>`;
  }
}

function displayDirectorSearchResults(director, films) {
  lastResults.director = { director, films };

  if (films.length === 0) {
    elements.filmsSearchResults.innerHTML = `<p>No directed films found for ${escapeHtml(director.name)}</p>`;
    return;
  }

  const existingFilms = mediaList.filter(m => m.type === 'film');
  const existingKeys = new Set(existingFilms.map(m => `${m.title}:${m.year}`));

  const profileImg = director.profile_path
    ? `https://image.tmdb.org/t/p/w185${director.profile_path}`
    : '';

  elements.filmsSearchResults.innerHTML = `
    <h3>
      ${profileImg ? `<img src="${escapeHtml(profileImg)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;margin-right:0.5rem;vertical-align:middle;">` : ''}
      ${escapeHtml(director.name)} — Filmography (${films.length})
      <button class="close-btn" data-action="close-results">&times;</button>
    </h3>
    ${films.map((film, index) => {
      const year = film.release_date ? parseInt(film.release_date.substring(0, 4)) : null;
      const posterUrl = film.poster_path
        ? `https://image.tmdb.org/t/p/w92${film.poster_path}`
        : '';
      const key = `${film.title}:${year}`;
      const isAdded = existingKeys.has(key);

      return `
        <div class="search-result-item">
          <img src="${escapeHtml(posterUrl)}" alt="${escapeHtml(film.title)}" onerror="this.style.display='none'">
          <div class="info">
            <div class="title">${escapeHtml(film.title)}</div>
            <div class="meta">${year || 'TBA'}${film.vote_average ? ` · ${film.vote_average.toFixed(1)} ★` : ''}</div>
          </div>
          <div class="actions">
            ${isAdded
              ? '<span class="added-indicator">Added</span>'
              : `<button class="btn btn-small btn-success" data-action="add-film-tmdb" data-index="${index}">Add</button>`
            }
          </div>
        </div>
      `;
    }).join('')}
  `;
}

async function addFilmFromTmdb(tmdbFilm, director) {
  if (!tmdbFilm) return;

  const tmdbKey = localStorage.getItem('tmdb_key');
  const watchmodeKey = localStorage.getItem('watchmode_key');
  const omdbKey = localStorage.getItem('omdb_key');

  const title = tmdbFilm.title;
  const year = tmdbFilm.release_date ? parseInt(tmdbFilm.release_date.substring(0, 4)) : null;
  const posterUrl = tmdbFilm.poster_path ? `https://image.tmdb.org/t/p/w92${tmdbFilm.poster_path}` : '';
  const directorName = director?.name || '';

  try {
    // Get TMDB movie details for IMDB ID
    const tmdbDetailRes = await fetch(
      `https://api.themoviedb.org/3/movie/${tmdbFilm.id}?language=en-US&append_to_response=external_ids`,
      { headers: { 'Authorization': `Bearer ${tmdbKey}` } }
    );

    let tmdbDetails = {};
    if (tmdbDetailRes.ok) {
      tmdbDetails = await tmdbDetailRes.json();
    }

    const imdbId = tmdbDetails.imdb_id || tmdbDetails.external_ids?.imdb_id || null;
    const runtime = tmdbDetails.runtime || null;
    const fullPosterUrl = tmdbDetails.poster_path
      ? `https://image.tmdb.org/t/p/w500${tmdbDetails.poster_path}`
      : posterUrl;

    // Try to find Watchmode ID via IMDB ID for streaming sources
    let watchmodeId = null;
    let streamingSources = [];

    if (watchmodeKey && imdbId) {
      try {
        const wmSearchRes = await fetch(
          `https://api.watchmode.com/v1/search/?apiKey=${watchmodeKey}&search_field=imdb_id&search_value=${imdbId}`
        );
        if (wmSearchRes.ok) {
          const wmSearchData = await wmSearchRes.json();
          if (wmSearchData.title_results && wmSearchData.title_results.length > 0) {
            watchmodeId = wmSearchData.title_results[0].id;
          }
        }
      } catch { /* continue without Watchmode */ }
    }

    if (watchmodeKey && watchmodeId) {
      try {
        const sourcesRes = await fetch(
          `https://api.watchmode.com/v1/title/${watchmodeId}/sources/?apiKey=${watchmodeKey}&regions=US`
        );
        if (sourcesRes.ok) {
          const sources = await sourcesRes.json();
          streamingSources = Array.isArray(sources)
            ? sources.filter(s => s.type === 'sub' || s.type === 'free')
            : [];
        }
      } catch { /* continue without sources */ }
    }

    // Optionally fetch OMDb data
    let omdbData = {};
    if (omdbKey && imdbId) {
      try {
        const omdbRes = await fetch(`https://www.omdbapi.com/?apikey=${omdbKey}&i=${imdbId}`);
        if (omdbRes.ok) omdbData = await omdbRes.json();
      } catch { /* ignore */ }
    }

    const filmId = watchmodeId
      ? `watchmode:film:${watchmodeId}`
      : `tmdb:film:${tmdbFilm.id}`;

    const film = {
      id: filmId,
      type: 'film',
      media_type: 'movie',
      title: title,
      creator: omdbData.Director || directorName || '',
      year: year,
      image_url: fullPosterUrl,
      external_url: imdbId ? `https://www.imdb.com/title/${imdbId}` : null,
      external_id: watchmodeId ? watchmodeId.toString() : tmdbFilm.id.toString(),
      imdb_id: imdbId,
      runtime: runtime || (omdbData.Runtime ? parseInt(omdbData.Runtime) : null),
      director: omdbData.Director || directorName || '',
      awards: omdbData.Awards || '',
      metascore: omdbData.Metascore ? parseInt(omdbData.Metascore) : null,
      streaming_sources: streamingSources,
      in_library: false,
      date_added: new Date().toISOString()
    };

    await saveItem(film);
    renderFilms();

    // Re-render cached filmography so the button flips to "Added"
    if (lastResults.director) {
      displayDirectorSearchResults(lastResults.director.director, lastResults.director.films);
    }

  } catch (error) {
    console.error('Failed to add film from TMDB:', error);
    showAlertDialog('Failed to add film: ' + error.message);
  }
}

function displayFilmSearchResults(films) {
  lastResults.films = films;

  if (films.length === 0) {
    elements.filmsSearchResults.innerHTML = '<p>No films found</p>';
    return;
  }

  const existingIds = new Set(mediaList.filter(m => m.type === 'film').map(m => m.external_id?.toString()));

  elements.filmsSearchResults.innerHTML = `
    <h3>Search Results <button class="close-btn" data-action="close-results">&times;</button></h3>
    ${films.map((film, index) => {
      const isAdded = existingIds.has(film.id?.toString());
      const isTv = film.type === 'tv_series' || film.type === 'tv_miniseries' || film.type === 'tv_special';

      return `
        <div class="search-result-item">
          <img src="${escapeHtml(film.image_url || '')}" alt="${escapeHtml(film.name)}" onerror="this.style.display='none'">
          <div class="info">
            <div class="title">${isTv ? '<span class="media-type-badge tv-badge">TV</span>' : ''}${escapeHtml(film.name)}</div>
            <div class="meta">${film.year || ''}</div>
          </div>
          <div class="actions">
            ${isAdded
              ? `<span class="added-indicator" data-action="jump-to" data-item-id="watchmode:film:${escapeHtml(String(film.id))}" title="Jump to item">Added</span>`
              : `<button class="btn btn-small btn-success" data-action="add-film" data-index="${index}">Add</button>`
            }
          </div>
        </div>
      `;
    }).join('')}
  `;
}

async function addFilm(result) {
  if (!result) return;

  const watchmodeKey = localStorage.getItem('watchmode_key');
  const watchmodeId = result.id;
  const country = 'US'; // Default to US region

  try {
    // Fetch film details and streaming sources in parallel
    const [detailsRes, sourcesRes] = await Promise.all([
      fetch(`https://api.watchmode.com/v1/title/${watchmodeId}/?apiKey=${watchmodeKey}`),
      fetch(`https://api.watchmode.com/v1/title/${watchmodeId}/sources/?apiKey=${watchmodeKey}&regions=${country}`)
    ]);

    let details = {};
    let detailsErrorMessage = '';
    if (detailsRes.ok) {
      try {
        details = await detailsRes.json();
      } catch {
        throw new Error('Failed to parse film details');
      }
    } else {
      try {
        details = await detailsRes.json();
      } catch {
        details = {};
      }
      detailsErrorMessage = details?.message || 'Failed to load film details';
      console.warn('Watchmode details unavailable, using fallback data.', detailsErrorMessage);
    }

    let sources = [];
    if (sourcesRes.ok) {
      try {
        sources = await sourcesRes.json();
      } catch {
        sources = [];
      }
    }

    // Try to get additional info from OMDb
    let omdbData = {};
    const omdbKey = localStorage.getItem('omdb_key');
    if (omdbKey && details.imdb_id) {
      try {
        const omdbRes = await fetch(`https://www.omdbapi.com/?apikey=${omdbKey}&i=${details.imdb_id}`);
        omdbData = await omdbRes.json();
      } catch { /* ignore */ }
    }

    const title = details.title || details.name || result.name || null;
    if (!title) {
      throw new Error(detailsErrorMessage || 'Film title is missing from Watchmode');
    }

    const year = details.year || result.year || null;
    const imageUrl = details.poster || result.image_url || null;
    const streamingSources = Array.isArray(sources)
      ? sources.filter(s => s.type === 'sub' || s.type === 'free')
      : [];

    const wmType = (details.type || '').toLowerCase();
    const media_type = (wmType.includes('tv_series') || wmType.includes('tv_miniseries') || wmType === 'tv_special') ? 'tv' : 'movie';

    const film = {
      id: `watchmode:film:${watchmodeId}`,
      type: 'film',
      media_type,
      title,
      creator: omdbData.Director || details.director || '',
      year,
      image_url: imageUrl,
      external_url: details.imdb_id ? `https://www.imdb.com/title/${details.imdb_id}` : null,
      external_id: watchmodeId.toString(),
      imdb_id: details.imdb_id,
      runtime: details.runtime_minutes || parseInt(omdbData.Runtime) || null,
      director: omdbData.Director || '',
      awards: omdbData.Awards || '',
      metascore: omdbData.Metascore ? parseInt(omdbData.Metascore) : null,
      streaming_sources: streamingSources,
      in_library: false,
      date_added: new Date().toISOString()
    };

    await saveItem(film);
    renderFilms();
    // Re-render cached results so the button flips to "Added" (no new API call)
    displayFilmSearchResults(lastResults.films);

  } catch (error) {
    console.error('Failed to add film:', error);
    showAlertDialog('Failed to add film: ' + error.message);
  }
}

function renderFilms() {
  let films = mediaList.filter(m => m.type === 'film');

  // Apply text filter
  const filterQuery = (elements.filmsFilter?.value || '').trim().toLowerCase();
  if (filterQuery) {
    films = films.filter(f =>
      f.title.toLowerCase().includes(filterQuery) ||
      (f.creator || '').toLowerCase().includes(filterQuery) ||
      (f.director || '').toLowerCase().includes(filterQuery)
    );
  }

  // Apply type filter
  const typeFilter = elements.filmsTypeFilter.value;
  if (typeFilter) {
    films = films.filter(f => (f.media_type || 'movie') === typeFilter);
  }

  // Apply filters
  const serviceFilter = elements.filmsServiceFilter.value;
  const streamableFilter = elements.filmsStreamableFilter.checked;
  const libraryFilter = elements.filmsLibraryFilter.checked;
  const unavailableFilter = elements.filmsUnavailableFilter.checked;

  if (streamableFilter) {
    films = films.filter(f => {
      const sources = mergeStreamingSources(f);
      // Only consider sources from user's selected services
      if (selectedServices.length > 0) {
        return sources.some(s => sourceMatchesService(s, selectedServices));
      }
      return sources.length > 0;
    });
  }

  if (libraryFilter) {
    films = films.filter(f => f.in_library);
  }

  if (unavailableFilter) {
    films = films.filter(f => {
      if (f.in_library) return false;
      const sources = mergeStreamingSources(f);
      if (selectedServices.length > 0) {
        return !sources.some(s => sourceMatchesService(s, selectedServices));
      }
      return sources.length === 0;
    });
  }

  if (serviceFilter) {
    films = films.filter(f => {
      const sources = mergeStreamingSources(f);
      return sources.some(s => s.source_id?.toString() === serviceFilter || s.sourceId?.toString() === serviceFilter);
    });
  }

  // Apply seen filter
  const seenFilter = elements.filmsSeenFilter?.value || '';
  if (seenFilter === 'seen') {
    films = films.filter(f => f.seen);
  } else if (seenFilter === 'unseen') {
    films = films.filter(f => !f.seen);
  }

  // Apply ranking list filter
  const rankingFilter = elements.filmsRankingFilter?.value || '';
  const rankByFilmId = new Map();
  if (rankingFilter) {
    films = films.filter(f => {
      const entry = getFilmRankings(f).find(r => r.list_name === rankingFilter);
      if (!entry) return false;
      rankByFilmId.set(f.id, entry.rank);
      return true;
    });
  }

  if (films.length === 0) {
    elements.filmsList.innerHTML = '';
    elements.filmsEmpty.classList.remove('hidden');
    return;
  }

  elements.filmsEmpty.classList.add('hidden');

  // Group by selected sort method
  const sortBy = elements.filmsSort.value;
  let grouped;
  if (sortBy === 'rank' && rankingFilter) {
    // Rank sort only makes sense within a single list; unranked entries go last
    const items = [...films].sort((a, b) => {
      const rankA = rankByFilmId.get(a.id);
      const rankB = rankByFilmId.get(b.id);
      if (rankA == null && rankB == null) return compareByTitle(a, b);
      if (rankA == null) return 1;
      if (rankB == null) return -1;
      return rankA - rankB;
    });
    grouped = [{ year: rankingFilter, items }];
  } else if (sortBy === 'added') {
    grouped = groupByDateAdded(films);
  } else {
    grouped = sortBy === 'title'
      ? groupByTitle(films)
      : groupByYear(films);
  }

  elements.filmsList.innerHTML = grouped.map(({ year, items }) => `
    <div class="year-header">${escapeHtml(String(year || 'Unknown Year'))}</div>
    ${items.map(film => {
      const allSources = mergeStreamingSources(film);
      // Only show services the user has selected
      const sources = selectedServices.length > 0
        ? allSources.filter(s => sourceMatchesService(s, selectedServices))
        : allSources;
      const streamingBadges = sources.slice(0, 3).map(s => {
        const url = buildStreamingUrl(film, s);
        if (url) {
          return `<a href="${escapeHtml(url)}" target="_blank" class="streaming-badge streaming-link">${escapeHtml(formatServiceName(s.name))}</a>`;
        }
        return `<span class="streaming-badge">${escapeHtml(formatServiceName(s.name))}</span>`;
      }).join('');

      const rankingBadges = getFilmRankings(film).map(r => {
        const badgeText = `${r.short_label}${r.rank != null ? ` #${r.rank}` : ''}`;
        return `<span class="ranking-badge" title="${escapeHtml(r.list_name)}${r.rank != null ? ` — #${r.rank}` : ''}">${escapeHtml(badgeText)}</span>`;
      }).join('');

      const flags = [
        film.seen ? '<span class="seen-badge">✓ Seen</span>' : '',
        film.rating ? `<span class="rating-badge">★ ${film.rating}</span>` : '',
      ].filter(Boolean).join('');

      const titleText = escapeHtml(film.title);
      const creatorText = escapeHtml(film.creator || film.director || '');
      const itemIdAttr = escapeHtml(film.id);

      return `
        <div class="media-card" data-item-id="${itemIdAttr}">
          <button class="poster-button" data-action="open-media-modal" data-item-id="${itemIdAttr}" title="View details">
            ${film.image_url
              ? `<img class="poster" src="${escapeHtml(film.image_url)}" alt="${titleText}">`
              : '<div class="poster-placeholder">🎬</div>'
            }
          </button>
          <div class="card-body">
            <div class="card-title" title="${titleText}">
              ${film.media_type === 'tv' ? '<span class="media-type-badge tv-badge">TV</span>' : ''}${film.external_url
                ? `<a href="${escapeHtml(film.external_url)}" target="_blank" rel="noopener" class="film-title-link">${titleText}</a>`
                : titleText}
            </div>
            <div class="card-meta">
              <span>${creatorText}</span>
              ${film.year ? `<span>${film.year}</span>` : ''}
              ${film.runtime ? `<span>${formatRuntime(film.runtime)}</span>` : ''}
            </div>
            ${flags ? `<div class="card-flags">${flags}</div>` : ''}
            ${rankingBadges ? `<div class="ranking-badges">${rankingBadges}</div>` : ''}
            ${streamingBadges ? `<div class="streaming-badges">${streamingBadges}</div>` : ''}
            <div class="card-actions">
              <button class="btn btn-small ${film.seen ? 'btn-success' : 'btn-secondary'}" data-action="toggle-seen" data-item-id="${itemIdAttr}">${film.seen ? 'Seen' : 'Mark Seen'}</button>
              <button class="btn btn-small ${film.in_library ? 'btn-success' : 'btn-secondary'}" data-action="toggle-library" data-item-id="${itemIdAttr}">${film.in_library ? 'In Library' : 'Add to Library'}</button>
              ${film.external_id ? `<button class="btn-refresh" data-refresh-id="${itemIdAttr}" data-action="refresh-sources" data-item-id="${itemIdAttr}" title="Refresh streaming sources">↻</button>` : ''}
              <button class="btn-remove" data-action="remove-media" data-item-id="${itemIdAttr}" data-tab="films" title="Remove">&times;</button>
            </div>
          </div>
        </div>
      `;
    }).join('')}
  `).join('');
}

async function refreshFilmSources(filmId) {
  const film = mediaList.find(m => m.id === filmId);
  if (!film || !film.external_id) return;

  const watchmodeKey = localStorage.getItem('watchmode_key');
  if (!watchmodeKey) {
    showAlertDialog('Watchmode API key not configured');
    return;
  }

  const btn = document.querySelector(`[data-refresh-id="${CSS.escape(filmId)}"]`);
  if (btn) {
    btn.disabled = true;
    btn.textContent = '...';
  }

  try {
    const fetches = [
      fetch(`https://api.watchmode.com/v1/title/${film.external_id}/sources/?apiKey=${watchmodeKey}&regions=US`)
    ];

    // If media_type is missing, also fetch title details to backfill it
    if (!film.media_type) {
      fetches.push(fetch(`https://api.watchmode.com/v1/title/${film.external_id}/?apiKey=${watchmodeKey}`));
    }

    const [sourcesRes, detailsRes] = await Promise.all(fetches);

    if (!sourcesRes.ok) throw new Error(`API error: ${sourcesRes.status}`);

    const sources = await sourcesRes.json();
    film.streaming_sources = Array.isArray(sources)
      ? sources.filter(s => s.type === 'sub' || s.type === 'free')
      : [];
    film.sources_last_synced = new Date().toISOString();

    // Backfill media_type from title details
    if (detailsRes && detailsRes.ok) {
      try {
        const details = await detailsRes.json();
        const wmType = (details.type || '').toLowerCase();
        film.media_type = (wmType.includes('tv_series') || wmType.includes('tv_miniseries') || wmType === 'tv_special') ? 'tv' : 'movie';
      } catch { /* ignore parse errors */ }
    }

    await saveItem(film);
    renderFilms();
  } catch (error) {
    console.error('Failed to refresh sources:', error);
    showAlertDialog('Failed to refresh streaming sources: ' + error.message);
    if (btn) {
      btn.disabled = false;
      btn.textContent = '↻';
    }
  }
}

// Optimistic toggle for boolean film fields (seen / in_library): flip and
// render immediately, roll back if the save fails.
async function toggleFilmFlag(id, field) {
  const film = mediaList.find(m => m.id === id);
  if (!film) return;

  film[field] = !film[field];
  renderFilms();

  try {
    await saveItem(film);
  } catch (error) {
    film[field] = !film[field];
    renderFilms();
    showAlertDialog('Failed to save: ' + error.message);
  }
}

// ============================================================================
// Film Rankings Module
// ============================================================================

function countRankingMatches(listName) {
  return mediaList.filter(m =>
    m.type === 'film' && getFilmRankings(m).some(r => r.list_name === listName)
  ).length;
}

function populateRankingFilter() {
  const filter = elements.filmsRankingFilter;
  if (!filter) return;

  const current = filter.value;
  const names = [...new Set(filmRankings.map(r => r.list_name))].sort();
  filter.innerHTML = '<option value="">All Lists</option>' +
    names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  if (names.includes(current)) filter.value = current;
}

async function importRankingCsv(event) {
  const fileInput = event.target;
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;

  const status = document.getElementById('ranking-import-status');
  const listName = document.getElementById('ranking-list-name').value.trim();
  const shortLabel = document.getElementById('ranking-list-label').value.trim();

  if (!listName || !shortLabel) {
    showAlertDialog('Enter a list name and badge label before importing.');
    return;
  }

  try {
    const text = await file.text();
    const entries = parseRankingCsv(text);
    if (entries.length === 0) throw new Error('No entries found in file');

    const exists = filmRankings.some(r => r.list_name === listName);
    if (exists) {
      const replace = await showConfirmDialog(`A list named "${listName}" already exists. Replace it?`, 'Replace');
      if (!replace) return;
    }

    status.textContent = `Importing ${entries.length} entries...`;

    if (exists) {
      const { error } = await supabaseClient
        .from('film_rankings')
        .delete()
        .eq('list_name', listName);
      if (error) throw error;
    }

    const rows = entries.map(e => ({ list_name: listName, short_label: shortLabel, ...e }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabaseClient
        .from('film_rankings')
        .insert(rows.slice(i, i + 500));
      if (error) throw error;
    }

    filmRankings = filmRankings.filter(r => r.list_name !== listName).concat(rows);
    rankingIndex = buildRankingIndex(filmRankings);
    populateRankingFilter();
    populateRankingListsSettings();
    renderFilms();

    status.textContent = `Imported ${entries.length} entries — ${countRankingMatches(listName)} match films in your list.`;
    document.getElementById('ranking-list-name').value = '';
    document.getElementById('ranking-list-label').value = '';

  } catch (error) {
    console.error('Ranking import failed:', error);
    status.textContent = '';
    const hint = (error.message || '').includes('film_rankings')
      ? '\n\nMake sure the film_rankings table exists — see SETUP.md.'
      : '';
    showAlertDialog('Import failed: ' + error.message + hint);
  }
}

function populateRankingListsSettings() {
  const container = document.getElementById('ranking-lists-list');
  if (!container) return;

  const names = [...new Set(filmRankings.map(r => r.list_name))].sort();
  if (names.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary)">No lists imported yet</p>';
    return;
  }

  container.innerHTML = names.map(name => {
    const entries = filmRankings.filter(r => r.list_name === name);
    const ranked = entries.some(e => e.rank != null);
    const matched = countRankingMatches(name);
    return `
      <span class="tag-item">
        ${escapeHtml(name)} (${escapeHtml(entries[0].short_label)}) — ${ranked ? 'ranked' : 'unranked'}, ${matched}/${entries.length} on your list
        <button data-action="delete-ranking-list" data-name="${escapeHtml(name)}" title="Delete list">&times;</button>
      </span>
    `;
  }).join('');
}

async function deleteRankingList(name) {
  const ok = await showConfirmDialog(`Delete the list "${name}" and its badges?`, 'Delete');
  if (!ok) return;

  try {
    const { error } = await supabaseClient
      .from('film_rankings')
      .delete()
      .eq('list_name', name);
    if (error) throw error;

    filmRankings = filmRankings.filter(r => r.list_name !== name);
    rankingIndex = buildRankingIndex(filmRankings);
    populateRankingFilter();
    populateRankingListsSettings();
    renderFilms();
  } catch (error) {
    showAlertDialog('Failed to delete list: ' + error.message);
  }
}

// ============================================================================
// Books Module
// ============================================================================

async function searchBooks() {
  const query = elements.booksSearch.value.trim();
  if (!query) return;

  elements.booksSearchResults.innerHTML = '<div class="loading">Searching</div>';
  elements.booksSearchResults.classList.remove('hidden');

  try {
    // Search both Open Library and Google Books in parallel
    const [olResults, gbResults] = await Promise.allSettled([
      searchOpenLibrary(query),
      searchGoogleBooks(query)
    ]);

    let books = [];
    if (olResults.status === 'fulfilled') books.push(...olResults.value);
    if (gbResults.status === 'fulfilled') books.push(...gbResults.value);

    // Deduplicate by title+author
    books = deduplicateBooks(books);

    displayBookSearchResults(books);

  } catch (error) {
    console.error('Book search error:', error);
    elements.booksSearchResults.innerHTML = `<p style="color: var(--accent);">Search failed: ${escapeHtml(error.message)}</p>`;
  }
}

async function searchOpenLibrary(query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=10`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);

    if (!response.ok) return [];

    const data = await response.json();
    return (data.docs || []).map(book => ({
      id: book.key,
      title: book.title,
      author: book.author_name?.[0] || 'Unknown',
      year: book.first_publish_year,
      cover: book.cover_i ? `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg` : null,
      pages: book.number_of_pages_median,
      source: 'openlibrary'
    }));
  } catch {
    return [];
  }
}

async function searchGoogleBooks(query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=10`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);

    if (!response.ok) return [];

    const data = await response.json();
    return (data.items || []).map(book => ({
      id: book.id,
      title: book.volumeInfo.title,
      author: book.volumeInfo.authors?.[0] || 'Unknown',
      year: book.volumeInfo.publishedDate ? parseInt(book.volumeInfo.publishedDate.substring(0, 4)) : null,
      cover: book.volumeInfo.imageLinks?.thumbnail?.replace('http:', 'https:'),
      pages: book.volumeInfo.pageCount,
      source: 'googlebooks'
    }));
  } catch {
    return [];
  }
}

function displayBookSearchResults(books) {
  lastResults.books = books;

  if (books.length === 0) {
    elements.booksSearchResults.innerHTML = '<p>No books found</p>';
    return;
  }

  const existingIds = new Set(mediaList.filter(m => m.type === 'book').map(m => m.external_id));

  elements.booksSearchResults.innerHTML = `
    <h3>Search Results <button class="close-btn" data-action="close-results">&times;</button></h3>
    ${books.map((book, index) => {
      const isAdded = existingIds.has(book.id);

      return `
        <div class="search-result-item">
          <img src="${escapeHtml(book.cover || '')}" alt="${escapeHtml(book.title)}" onerror="this.style.display='none'">
          <div class="info">
            <div class="title">${escapeHtml(book.title)}</div>
            <div class="meta">${escapeHtml(book.author)} ${book.year ? `(${book.year})` : ''}</div>
          </div>
          <div class="actions">
            ${isAdded
              ? `<span class="added-indicator" data-action="jump-to" data-item-id="book:${escapeHtml(book.source)}:${escapeHtml(book.id)}" title="Jump to item">Added</span>`
              : `<button class="btn btn-small btn-success" data-action="add-book" data-index="${index}">Add</button>`
            }
          </div>
        </div>
      `;
    }).join('')}
  `;
}

async function addBook(book) {
  if (!book) return;

  const item = {
    id: `book:${book.source}:${book.id}`,
    type: 'book',
    title: book.title,
    creator: book.author,
    year: book.year || null,
    image_url: book.cover || null,
    external_id: book.id,
    pages: book.pages || null,
    status: 'want',
    is_fiction: null,
    tags: [],
    notes: '',
    recommended_by: '',
    has_audiobook: false,
    has_paperbook: false,
    has_ebook: false,
    date_added: new Date().toISOString()
  };

  try {
    await saveItem(item);
    renderBooks();
    // Re-render cached results so the button flips to "Added" (no new API call)
    displayBookSearchResults(lastResults.books);
  } catch (error) {
    showAlertDialog('Failed to add book: ' + error.message);
  }
}

function renderBooks() {
  let books = mediaList.filter(m => m.type === 'book');

  // Apply text filter
  const filterQuery = (elements.booksFilter?.value || '').trim().toLowerCase();
  if (filterQuery) {
    books = books.filter(b =>
      b.title.toLowerCase().includes(filterQuery) ||
      (b.creator || '').toLowerCase().includes(filterQuery)
    );
  }

  // Apply filters
  const statusFilter = elements.booksStatusFilter.value;
  const typeFilter = elements.booksTypeFilter.value;
  const tagFilter = elements.booksTagFilter.value;

  if (statusFilter) {
    books = books.filter(b => b.status === statusFilter);
  }
  if (typeFilter) {
    books = books.filter(b =>
      typeFilter === 'fiction' ? b.is_fiction === true : b.is_fiction === false
    );
  }
  if (tagFilter) {
    books = books.filter(b => (b.tags || []).includes(tagFilter));
  }

  // Hide read books if setting is enabled
  const hideReadBooks = localStorage.getItem('hide_read_books') === 'true';
  if (hideReadBooks && !statusFilter) {
    books = books.filter(b => b.status !== 'read');
  }

  // Currently reading section (from the same filtered set, so the type/tag
  // filters apply to it too)
  const currentlyReading = books.filter(b => b.status === 'reading');
  if (currentlyReading.length > 0 && !statusFilter) {
    elements.booksCurrentlyReading.classList.remove('hidden');
    elements.booksCurrentlyReading.innerHTML = `
      <h3>Currently Reading</h3>
      <div class="media-grid">
        ${currentlyReading.map(book => renderBookCard(book)).join('')}
      </div>
    `;
  } else {
    elements.booksCurrentlyReading.classList.add('hidden');
  }

  // Filter out currently reading from main list if showing all
  if (!statusFilter) {
    books = books.filter(b => b.status !== 'reading');
  }

  if (books.length === 0 && currentlyReading.length === 0) {
    elements.booksList.innerHTML = '';
    elements.booksEmpty.classList.remove('hidden');
    return;
  }

  elements.booksEmpty.classList.add('hidden');

  // Group by selected sort method
  const sortBy = elements.booksSort.value;
  const grouped = sortBy === 'added'
    ? groupByDateAdded(books)
    : sortBy === 'title'
      ? groupByTitle(books)
      : groupByYear(books);

  elements.booksList.innerHTML = grouped.map(({ year, items }) => `
    <div class="year-header">${escapeHtml(String(year || 'Unknown Year'))}</div>
    ${items.map(book => renderBookCard(book)).join('')}
  `).join('');
}

function renderBookCard(book) {
  const statusClass = book.status || 'want';
  const statusLabel = { want: 'Want to Read', reading: 'Reading', read: 'Read' }[statusClass] || '';
  const typeLabel = book.is_fiction === true ? 'Fiction' : book.is_fiction === false ? 'Nonfiction' : '';
  const titleText = escapeHtml(book.title);
  const creatorText = escapeHtml(book.creator);
  const amazonUrl = escapeHtml(buildAmazonBookUrl(book.title, book.creator));
  const itemIdAttr = escapeHtml(book.id);

  return `
    <div class="media-card book-card" data-item-id="${itemIdAttr}">
      <button class="poster-button" data-action="open-book-modal" data-item-id="${itemIdAttr}" title="View details">
        ${book.image_url
          ? `<img class="poster" src="${escapeHtml(book.image_url)}" alt="${titleText}">`
          : '<div class="poster-placeholder">📚</div>'
        }
      </button>
      <div class="card-body">
        <div class="card-title">
          <a class="book-title-link" href="${amazonUrl}" target="_blank" rel="noopener noreferrer" title="${titleText}">${titleText}</a>
        </div>
        <div class="card-meta">
          <span>${creatorText}</span>
          ${book.year ? `<span>${book.year}</span>` : ''}
        </div>
        <div class="card-badges">
          <span class="status-badge ${statusClass}">${statusLabel}</span>
          ${typeLabel ? `<span class="status-badge type-${book.is_fiction ? 'fiction' : 'nonfiction'}">${typeLabel}</span>` : ''}
          ${book.rating ? `<span class="rating-badge">★ ${book.rating}</span>` : ''}
        </div>
        <div class="card-actions">
          <button class="btn-remove" data-action="remove-media" data-item-id="${itemIdAttr}" data-tab="books" title="Remove">&times;</button>
        </div>
      </div>
    </div>
  `;
}

function openBookModal(id) {
  const book = mediaList.find(m => m.id === id);
  if (!book) return;

  const idAttr = escapeHtml(id);

  document.getElementById('book-modal-title').textContent = book.title;
  document.getElementById('book-modal-body').innerHTML = `
    <div class="book-detail-grid">
      <div class="book-detail-row">
        <label>Status</label>
        <select data-action="book-field" data-field="status" data-item-id="${idAttr}">
          <option value="want" ${book.status === 'want' ? 'selected' : ''}>Want to Read</option>
          <option value="reading" ${book.status === 'reading' ? 'selected' : ''}>Currently Reading</option>
          <option value="read" ${book.status === 'read' ? 'selected' : ''}>Read</option>
        </select>
      </div>
      <div class="book-detail-row">
        <label>Type</label>
        <select data-action="book-field" data-field="is_fiction" data-item-id="${idAttr}">
          <option value="" ${book.is_fiction === null ? 'selected' : ''}>Not Set</option>
          <option value="true" ${book.is_fiction === true ? 'selected' : ''}>Fiction</option>
          <option value="false" ${book.is_fiction === false ? 'selected' : ''}>Nonfiction</option>
        </select>
      </div>
      <div class="book-detail-row">
        <label>Recommended By</label>
        <input type="text" value="${escapeHtml(book.recommended_by || '')}" data-action="book-field" data-field="recommended_by" data-item-id="${idAttr}">
      </div>
      <div class="book-detail-row">
        <label>Formats Owned</label>
        <div>
          <label class="checkbox-label" style="display: inline-flex; margin-right: 1rem;">
            <input type="checkbox" ${book.has_audiobook ? 'checked' : ''} data-action="book-field" data-field="has_audiobook" data-item-id="${idAttr}"> Audiobook
          </label>
          <label class="checkbox-label" style="display: inline-flex; margin-right: 1rem;">
            <input type="checkbox" ${book.has_paperbook ? 'checked' : ''} data-action="book-field" data-field="has_paperbook" data-item-id="${idAttr}"> Paperback
          </label>
          <label class="checkbox-label" style="display: inline-flex;">
            <input type="checkbox" ${book.has_ebook ? 'checked' : ''} data-action="book-field" data-field="has_ebook" data-item-id="${idAttr}"> Ebook
          </label>
        </div>
      </div>
      <div class="book-detail-row">
        <label>Rating</label>
        ${ratingSelectHtml(book, 'book-field', idAttr)}
      </div>
      <div class="book-detail-row">
        <label>Tags</label>
        <div>
          <div class="book-tags-container">
            ${(book.tags || []).map(tag => `
              <span class="book-tag">${escapeHtml(tag)} <button data-action="remove-book-tag" data-item-id="${idAttr}" data-tag="${escapeHtml(tag)}">&times;</button></span>
            `).join('')}
          </div>
          <div style="margin-top: 0.5rem; display: flex; gap: 0.5rem;">
            <input type="text" data-action="new-tag-input" data-item-id="${idAttr}" list="all-tags-datalist" placeholder="Add tag..." style="flex: 1;">
            <datalist id="all-tags-datalist">
              ${allTags.map(tag => `<option value="${escapeHtml(tag)}">`).join('')}
            </datalist>
            <button class="btn btn-small" data-action="add-book-tag" data-item-id="${idAttr}">Add</button>
          </div>
        </div>
      </div>
      <div class="book-detail-row" style="align-items: flex-start;">
        <label>Notes</label>
        <textarea data-action="book-field" data-field="notes" data-item-id="${idAttr}">${escapeHtml(book.notes || '')}</textarea>
      </div>
    </div>
  `;

  document.getElementById('book-modal').classList.remove('hidden');
}

async function updateBookField(id, field, value) {
  const book = mediaList.find(m => m.id === id);
  if (!book) return;

  const previous = book[field];
  book[field] = value;

  // Update dates based on status
  if (field === 'status') {
    if (value === 'reading' && !book.date_started) {
      book.date_started = new Date().toISOString();
    } else if (value === 'read' && !book.date_finished) {
      book.date_finished = new Date().toISOString();
    }
  }

  try {
    await saveItem(book);
    renderBooks();
  } catch (error) {
    book[field] = previous;
    renderBooks();
    showSaveFieldError(field, error);
  }
}

async function addBookTag(id) {
  const input = document.querySelector('#book-modal input[data-action="new-tag-input"]');
  if (!input) return;
  const tag = input.value.trim();
  if (!tag) return;

  const book = mediaList.find(m => m.id === id);
  if (!book) return;

  if (!book.tags) book.tags = [];
  if (!book.tags.includes(tag)) {
    book.tags.push(tag);

    // Update global tags
    if (!allTags.includes(tag)) {
      allTags.push(tag);
      allTags.sort();
      populateFilters();
    }

    await saveItem(book);
    openBookModal(id); // Refresh modal
    renderBooks();
  }

  input.value = '';
}

async function removeBookTag(id, tag) {
  const book = mediaList.find(m => m.id === id);
  if (!book) return;

  book.tags = (book.tags || []).filter(t => t !== tag);
  await saveItem(book);
  openBookModal(id); // Refresh modal
  renderBooks();
}

// ============================================================================
// Media details modal (films & albums): rating + notes
// ============================================================================

function ratingSelectHtml(item, action, idAttr) {
  const options = ['<option value="">Not Rated</option>'];
  for (let i = 10; i >= 1; i--) {
    options.push(`<option value="${i}" ${item.rating === i ? 'selected' : ''}>${'★'.repeat(Math.round(i / 2)) || '★'} ${i}/10</option>`);
  }
  return `<select data-action="${action}" data-field="rating" data-item-id="${idAttr}">${options.join('')}</select>`;
}

function openMediaModal(id) {
  const item = mediaList.find(m => m.id === id);
  if (!item) return;

  const idAttr = escapeHtml(id);
  const metaParts = [
    item.creator ? escapeHtml(item.creator) : '',
    item.year ? String(item.year) : '',
    item.runtime ? formatRuntime(item.runtime) : '',
  ].filter(Boolean).join(' · ');

  const filmExtras = item.type === 'film' ? `
    <div class="book-detail-row">
      <label>Watched</label>
      <div>
        <label class="checkbox-label" style="display: inline-flex; margin-right: 1rem;">
          <input type="checkbox" ${item.seen ? 'checked' : ''} data-action="media-field" data-field="seen" data-item-id="${idAttr}"> Seen
        </label>
        <label class="checkbox-label" style="display: inline-flex;">
          <input type="checkbox" ${item.in_library ? 'checked' : ''} data-action="media-field" data-field="in_library" data-item-id="${idAttr}"> In Library
        </label>
      </div>
    </div>
    ${item.awards ? `<div class="book-detail-row"><label>Awards</label><div>${escapeHtml(item.awards)}</div></div>` : ''}
    ${item.metascore ? `<div class="book-detail-row"><label>Metascore</label><div>${item.metascore}</div></div>` : ''}
  ` : '';

  document.getElementById('film-modal-title').textContent = item.title;
  document.getElementById('film-modal-body').innerHTML = `
    <div class="book-detail-grid">
      ${metaParts ? `<div class="book-detail-row"><label>Info</label><div>${metaParts}</div></div>` : ''}
      ${filmExtras}
      <div class="book-detail-row">
        <label>Rating</label>
        ${ratingSelectHtml(item, 'media-field', idAttr)}
      </div>
      <div class="book-detail-row" style="align-items: flex-start;">
        <label>Notes</label>
        <textarea data-action="media-field" data-field="notes" data-item-id="${idAttr}" placeholder="Your thoughts...">${escapeHtml(item.notes || '')}</textarea>
      </div>
    </div>
  `;

  document.getElementById('film-modal').classList.remove('hidden');
}

async function updateMediaField(id, field, value) {
  const item = mediaList.find(m => m.id === id);
  if (!item) return;

  const previous = item[field];
  item[field] = value;

  try {
    await saveItem(item);
    if (item.type === 'film') renderFilms();
    else if (item.type === 'album') renderMusic();
    else renderBooks();
  } catch (error) {
    item[field] = previous;
    if (item.type === 'film') renderFilms();
    else if (item.type === 'album') renderMusic();
    else renderBooks();
    showSaveFieldError(field, error);
  }
}

function showSaveFieldError(field, error) {
  let message = 'Failed to save: ' + error.message;
  if (field === 'rating' && /column|rating/i.test(error.message || '')) {
    message += '\n\nIf you created your database before ratings existed, run this in the Supabase SQL editor:\nALTER TABLE medialist ADD COLUMN IF NOT EXISTS rating INTEGER;';
  }
  showAlertDialog(message);
}

// ============================================================================
// Shared Utilities
// ============================================================================

function scrollToItem(itemId) {
  const card = document.querySelector(`.media-card[data-item-id="${CSS.escape(itemId)}"]`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('highlight');
    setTimeout(() => card.classList.remove('highlight'), 2000);
  }
}

function openSpotifyLink(spotifyId, webUrl) {
  const appUrl = buildSpotifyAppUrl(spotifyId, webUrl);
  const fallbackUrl = webUrl || buildSpotifyWebUrl(spotifyId, webUrl);
  const start = Date.now();

  window.location = appUrl;

  setTimeout(() => {
    if (document.visibilityState === 'visible' && Date.now() - start < 1500) {
      window.open(fallbackUrl, '_blank');
    }
  }, 900);
}

async function removeMedia(id, tab) {
  const ok = await showConfirmDialog('Remove this item from your list?', 'Remove');
  if (!ok) return;

  try {
    await deleteItem(id);
    if (tab === 'music') renderMusic();
    else if (tab === 'films') renderFilms();
    else if (tab === 'books') renderBooks();
  } catch (error) {
    showAlertDialog('Failed to remove: ' + error.message);
  }
}

// ============================================================================
// Dialogs (replaces native alert/confirm; message set via textContent)
// ============================================================================

function showDialog(message, buttons) {
  return new Promise(resolve => {
    const existing = document.getElementById('app-dialog');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'app-dialog';
    overlay.className = 'modal';

    const content = document.createElement('div');
    content.className = 'modal-content';
    content.style.maxWidth = '420px';

    const body = document.createElement('div');
    body.className = 'modal-body';
    body.style.cssText = 'text-align: center; padding: 2rem;';

    const text = document.createElement('p');
    text.style.cssText = 'margin-bottom: 1.5rem; font-size: 1.05rem; white-space: pre-wrap; overflow-wrap: anywhere;';
    text.textContent = message;

    const row = document.createElement('div');
    row.style.cssText = 'display: flex; gap: 1rem; justify-content: center; flex-wrap: wrap;';

    const done = value => {
      document.removeEventListener('keydown', onKeydown);
      overlay.remove();
      resolve(value);
    };
    const onKeydown = e => {
      if (e.key === 'Escape') done(null);
    };

    buttons.forEach(btn => {
      const b = document.createElement('button');
      b.className = btn.secondary ? 'btn btn-secondary' : 'btn';
      b.textContent = btn.label;
      b.addEventListener('click', () => done(btn.value));
      row.appendChild(b);
    });

    overlay.addEventListener('click', e => {
      if (e.target === overlay) done(null);
    });
    document.addEventListener('keydown', onKeydown);

    body.appendChild(text);
    body.appendChild(row);
    content.appendChild(body);
    overlay.appendChild(content);
    document.body.appendChild(overlay);
  });
}

function showAlertDialog(message) {
  return showDialog(message, [{ label: 'OK', value: true }]);
}

async function showConfirmDialog(message, confirmLabel = 'OK') {
  const result = await showDialog(message, [
    { label: 'Cancel', value: false, secondary: true },
    { label: confirmLabel, value: true },
  ]);
  return result === true;
}

// ============================================================================
// Settings
// ============================================================================

function openSettings() {
  // Populate current values
  document.getElementById('settings-supabase-url').value = localStorage.getItem('supabase_url') || '';
  document.getElementById('settings-supabase-key').value = localStorage.getItem('supabase_key') || '';
  document.getElementById('settings-spotify-client-id').value = localStorage.getItem('spotify_client_id') || '';
  document.getElementById('settings-spotify-client-secret').value = localStorage.getItem('spotify_client_secret') || '';
  document.getElementById('settings-watchmode-key').value = localStorage.getItem('watchmode_key') || '';
  document.getElementById('settings-omdb-key').value = localStorage.getItem('omdb_key') || '';
  document.getElementById('settings-tmdb-key').value = localStorage.getItem('tmdb_key') || '';

  // Populate tags
  const tagsList = document.getElementById('book-tags-list');
  tagsList.innerHTML = allTags.map(tag => `
    <span class="tag-item">${escapeHtml(tag)} <button data-action="delete-global-tag" data-tag="${escapeHtml(tag)}">&times;</button></span>
  `).join('') || '<p style="color: var(--text-secondary)">No tags yet</p>';

  // Populate display options
  const hideReadCheckbox = document.getElementById('settings-hide-read-books');
  hideReadCheckbox.checked = localStorage.getItem('hide_read_books') === 'true';
  hideReadCheckbox.onchange = () => {
    localStorage.setItem('hide_read_books', hideReadCheckbox.checked);
    renderBooks();
  };

  // Populate streaming services
  populateServicesSettings();

  // Populate film ranking lists
  populateRankingListsSettings();

  elements.settingsModal.classList.remove('hidden');
}

async function saveSettings() {
  localStorage.setItem('supabase_url', document.getElementById('settings-supabase-url').value.trim());
  localStorage.setItem('supabase_key', document.getElementById('settings-supabase-key').value.trim());
  localStorage.setItem('spotify_client_id', document.getElementById('settings-spotify-client-id').value.trim());
  localStorage.setItem('spotify_client_secret', document.getElementById('settings-spotify-client-secret').value.trim());
  localStorage.setItem('watchmode_key', document.getElementById('settings-watchmode-key').value.trim());
  localStorage.setItem('omdb_key', document.getElementById('settings-omdb-key').value.trim());
  localStorage.setItem('tmdb_key', document.getElementById('settings-tmdb-key').value.trim());

  await showAlertDialog('Settings saved. Reloading to apply changes...');
  location.reload();
}

async function deleteGlobalTag(tag) {
  const ok = await showConfirmDialog(`Delete tag "${tag}" from all books?`, 'Delete');
  if (!ok) return;

  try {
    // Remove from all books in one batched save
    const booksWithTag = mediaList.filter(m => m.type === 'book' && (m.tags || []).includes(tag));
    booksWithTag.forEach(book => {
      book.tags = book.tags.filter(t => t !== tag);
    });
    await saveItemsBatch(booksWithTag);

    allTags = allTags.filter(t => t !== tag);
    populateFilters();
    openSettings(); // Refresh
    renderBooks();
  } catch (error) {
    showAlertDialog('Failed to delete tag: ' + error.message);
  }
}

function exportData() {
  const data = {
    version: 1,
    exportedAt: new Date().toISOString(),
    mediaList,
    allTags
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `medialist-export-${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importData(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (!data.mediaList && !data.readlist && !data.watchlist) {
      throw new Error('Invalid data format');
    }

    const mode = await showDialog(
      'Replace existing data, or merge new items into your current list?',
      [
        { label: 'Cancel', value: null, secondary: true },
        { label: 'Merge', value: 'merge', secondary: true },
        { label: 'Replace', value: 'replace' },
      ]
    );
    if (!mode) return;
    const replace = mode === 'replace';

    // scope: which rows a "replace" wipes ('all', or one type)
    let items, scope;
    if (data.mediaList) {
      items = data.mediaList;
      scope = 'all';
    } else if (data.readlist) {
      items = convertBookReadlistFormat(data.readlist);
      scope = 'book';
    } else {
      items = convertFilmWatchlistFormat(data.watchlist);
      scope = 'film';
    }

    let toSave;
    if (replace) {
      // Delete the replaced rows from Supabase too, not just locally
      let del = supabaseClient.from('medialist').delete();
      del = scope === 'all' ? del.neq('id', '') : del.eq('type', scope);
      const { error } = await del;
      if (error) throw error;

      mediaList = scope === 'all' ? [] : mediaList.filter(m => m.type !== scope);
      toSave = items;
    } else {
      const existingIds = new Set(mediaList.map(m => m.id));
      toSave = items.filter(item => !existingIds.has(item.id));
    }

    await saveItemsBatch(toSave);
    mediaList = mediaList.concat(toSave);
    resortMediaList();

    // Update tags
    recomputeTags();
    if (data.allTags || data.all_tags) {
      const newTags = data.allTags || data.all_tags || [];
      allTags = [...new Set([...allTags, ...newTags])].sort();
    }

    renderAll();
    showAlertDialog(`Import complete — ${toSave.length} item${toSave.length === 1 ? '' : 's'} ${replace ? 'imported' : 'added'}.`);

  } catch (error) {
    console.error('Import error:', error);
    showAlertDialog('Import failed: ' + error.message);
  }
}

function convertBookReadlistFormat(readlist) {
  return readlist.map(book => ({
    id: `book:imported:${book.id}`,
    type: 'book',
    title: book.title,
    creator: book.author,
    year: book.year,
    image_url: book.cover,
    external_id: book.id,
    pages: book.pages,
    status: book.status || 'want',
    is_fiction: book.isFiction,
    tags: book.tags || [],
    notes: book.notes || '',
    recommended_by: book.recommendedBy || '',
    has_audiobook: book.hasAudiobook || false,
    has_paperbook: book.hasPaperbook || false,
    has_ebook: book.hasEbook || false,
    date_added: book.dateAdded ? new Date(book.dateAdded).toISOString() : new Date().toISOString(),
    date_started: book.dateStarted ? new Date(book.dateStarted).toISOString() : null,
    date_finished: book.dateFinished ? new Date(book.dateFinished).toISOString() : null
  }));
}

function convertFilmWatchlistFormat(watchlist) {
  return watchlist.map(film => ({
    id: `watchmode:film:${film.id}`,
    type: 'film',
    media_type: film.media_type || 'movie',
    title: film.title,
    creator: film.director || '',
    year: film.year,
    image_url: film.poster,
    external_id: film.id?.toString(),
    imdb_id: film.imdbId,
    runtime: film.runtime,
    director: film.director || '',
    awards: film.awards || '',
    metascore: film.metascore,
    streaming_sources: film.streamingSources || [],
    manual_streaming_sources: film.manualStreamingSources || [],
    in_library: film.inLibrary || false,
    date_added: film.lastUpdated ? new Date(film.lastUpdated).toISOString() : new Date().toISOString()
  }));
}
