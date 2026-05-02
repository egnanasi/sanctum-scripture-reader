const app = document.querySelector("#app");

const BOOKS = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah", "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon", "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"
];
const BOOK_INDEX = new Map(BOOKS.map((book, index) => [book, index + 1]));
const POETIC_BOOKS = new Set(["Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon", "Lamentations"]);
const STORE_KEY = "sanctum.reader.v1";

const state = {
  bible: [],
  bookChapters: new Map(),
  totalWords: 0,
  loading: true,
  view: "home",
  readerMode: "plan",
  browseOpen: false,
  browseBook: "Genesis",
  browseChapter: 1,
  browseVerse: 1,
  planDays: 365,
  customDays: 120,
  plan: null,
  dayIndex: 0,
  segmentIndex: 0,
  sheet: false,
  activeVerseId: null,
  store: {
    planDays: null,
    dayIndex: 0,
    segmentIndex: 0,
    completedDays: [],
    browseBook: "Genesis",
    browseChapter: 1,
    browseSegmentIndex: 0,
    showVerseNumbers: true,
    highlights: {},
    notes: {},
    savedVerses: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);

const normalizeText = (text) => text.replace(/^[#¶]\s*/, "").replace(/[‹›]/g, "");
const wordCount = (text) => normalizeText(text).replace(/[\[\]]/g, "").trim().split(/\s+/).filter(Boolean).length;
const cleanVerseText = (text) => normalizeText(text).replace(/\[([^\]]+)\]/g, "<em>$1</em>");
const verseId = (verse) => `${verse.book}.${verse.chapter}.${verse.verse}`;
const referenceFor = (verse) => `${verse.book} ${verse.chapter}:${verse.verse}`;
const sameReference = (start, end) => start.book === end.book && start.chapter === end.chapter && start.verse === end.verse;
const passageReference = (start, end) => {
  if (sameReference(start, end)) return referenceFor(start);
  if (start.book === end.book && start.chapter === end.chapter) return `${start.book} ${start.chapter}:${start.verse}-${end.verse}`;
  if (start.book === end.book) return `${start.book} ${start.chapter}:${start.verse}-${end.chapter}:${end.verse}`;
  return `${referenceFor(start)} - ${referenceFor(end)}`;
};

function loadStore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved) state.store = { ...state.store, ...saved };
  } catch {
    localStorage.removeItem(STORE_KEY);
  }
}

function persistStore(patch = {}) {
  state.store = { ...state.store, ...patch, updatedAt: new Date().toISOString() };
  localStorage.setItem(STORE_KEY, JSON.stringify(state.store));
}

async function loadBible() {
  const candidates = [
    "./public/data/biblesupersearch-kjv.json",
    "./data/biblesupersearch-kjv.json",
    "/public/data/biblesupersearch-kjv.json",
    "/data/biblesupersearch-kjv.json"
  ];
  let response;
  for (const path of candidates) {
    response = await fetch(path);
    if (response.ok) break;
  }
  if (!response?.ok) throw new Error("Unable to load local KJV Bible dataset.");
  const raw = await response.json();

  const rows = raw.verses || Object.entries(raw).map(([reference, text]) => {
    const match = reference.match(/^(.+) (\d+):(\d+)$/);
    return { book_name: match[1], book: BOOK_INDEX.get(match[1]), chapter: Number(match[2]), verse: Number(match[3]), text };
  });

  state.bible = rows.map((row, index) => {
    const book = row.book_name;
    const chapter = Number(row.chapter);
    const verse = Number(row.verse);
    const text = row.text;
    return {
      id: `${book}.${chapter}.${verse}`,
      index,
      book,
      book_order: Number(row.book) || BOOK_INDEX.get(book),
      testament: (Number(row.book) || BOOK_INDEX.get(book)) <= 39 ? "Old Testament" : "New Testament",
      chapter,
      verse,
      text: normalizeText(text),
      html: cleanVerseText(text),
      paragraphStart: /^[#¶]/.test(text),
      words: wordCount(text),
      poetic: POETIC_BOOKS.has(book)
    };
  });
  state.totalWords = state.bible.reduce((sum, verse) => sum + verse.words, 0);
  state.bookChapters = buildBookChapters(state.bible);
  state.browseBook = state.bookChapters.has(state.store.browseBook) ? state.store.browseBook : "Genesis";
  state.browseChapter = sanitizeChapter(state.browseBook, state.store.browseChapter || 1);
  state.loading = false;
}

function buildBookChapters(verses) {
  const chapters = new Map();
  verses.forEach((verse) => {
    if (!chapters.has(verse.book)) chapters.set(verse.book, new Set());
    chapters.get(verse.book).add(verse.chapter);
  });
  return new Map(Array.from(chapters.entries()).map(([book, values]) => [book, Array.from(values).sort((a, b) => a - b)]));
}

function sanitizeChapter(book, chapter) {
  const chapters = state.bookChapters.get(book) || [1];
  const numeric = Number(chapter);
  return chapters.includes(numeric) ? numeric : chapters[0];
}

function generatePlan(days) {
  const total = state.totalWords;
  const perDay = total / days;
  const plan = [];
  let startIndex = 0;

  for (let day = 1; day <= days; day += 1) {
    if (day === days) {
      plan.push(makePlanDay(day, startIndex, state.bible.length - 1));
      break;
    }

    const target = perDay * day;
    const min = target - perDay * 0.18;
    const max = target + perDay * 0.22;
    let running = state.bible.slice(0, startIndex).reduce((sum, verse) => sum + verse.words, 0);
    let bestIndex = startIndex;
    let bestScore = Infinity;

    for (let i = startIndex; i < state.bible.length - 1; i += 1) {
      running += state.bible[i].words;
      const verse = state.bible[i];
      const next = state.bible[i + 1];
      const isChapterEnd = verse.book !== next.book || verse.chapter !== next.chapter;
      const isParagraphRest = next.paragraphStart && running >= min;
      const inRange = running >= min && running <= max;
      const boundaryBonus = isChapterEnd ? 0.55 : isParagraphRest ? 0.82 : 1;
      const score = Math.abs(target - running) * boundaryBonus;

      if ((inRange || running >= target) && score < bestScore) {
        bestScore = score;
        bestIndex = i;
      }
      if (running > max && bestIndex > startIndex) break;
    }

    plan.push(makePlanDay(day, startIndex, bestIndex));
    startIndex = bestIndex + 1;
  }

  return plan;
}

function makePlanDay(day, startIndex, endIndex) {
  const verses = state.bible.slice(startIndex, endIndex + 1);
  const start = verses[0];
  const end = verses[verses.length - 1];
  return {
    day,
    startIndex,
    endIndex,
    wordCount: verses.reduce((sum, verse) => sum + verse.words, 0),
    reference: passageReference(start, end),
    segments: segmentVerses(verses)
  };
}

function segmentVerses(verses) {
  const segments = [];
  let current = [];
  let words = 0;

  verses.forEach((verse, index) => {
    const previous = verses[index - 1];
    const chapterChanged = previous && (previous.book !== verse.book || previous.chapter !== verse.chapter);
    const canBreak = current.length && words >= 115 && (verse.paragraphStart || chapterChanged || previous?.poetic);
    const mustBreak = current.length && words >= 220;

    if (canBreak || mustBreak) {
      segments.push(makeSegment(current));
      current = [];
      words = 0;
    }

    current.push(verse);
    words += verse.words;
  });

  if (current.length) segments.push(makeSegment(current));
  return segments;
}

function makeSegment(verses) {
  const first = verses[0];
  const last = verses[verses.length - 1];
  return {
    id: `${verseId(first)}-${verseId(last)}`,
    reference: passageReference(first, last),
    verses,
    wordCount: verses.reduce((sum, verse) => sum + verse.words, 0)
  };
}

function preparePlan(days) {
  state.planDays = days;
  state.plan = generatePlan(days);
  state.dayIndex = Math.min(state.store.dayIndex || 0, state.plan.length - 1);
  state.segmentIndex = Math.min(state.store.segmentIndex || 0, currentDay().segments.length - 1);
  persistStore({ planDays: days, dayIndex: state.dayIndex, segmentIndex: state.segmentIndex });
}

function currentDay() {
  return state.plan[state.dayIndex];
}

function currentReading() {
  if (state.readerMode === "browse") return currentBrowseReading();
  return {
    mode: "plan",
    eyebrow: `Day ${currentDay().day}`,
    title: currentDay().reference,
    reference: currentDay().reference,
    segments: currentDay().segments,
    completeLabel: "Keep my place",
    progressLabel: `${state.segmentIndex + 1} / ${currentDay().segments.length}`
  };
}

function currentBrowseReading(book = state.browseBook, chapter = state.browseChapter) {
  const verses = state.bible.filter((verse) => verse.book === book && verse.chapter === chapter);
  const segments = segmentVerses(verses);
  return {
    mode: "browse",
    eyebrow: book,
    title: `Chapter ${chapter}`,
    reference: `${book} ${chapter}`,
    segments,
    completeLabel: "Keep this place",
    progressLabel: `${state.segmentIndex + 1} / ${segments.length}`
  };
}

function currentSegment() {
  return currentReading().segments[state.segmentIndex];
}

function goToReader(dayIndex = state.dayIndex, segmentIndex = 0) {
  state.view = "reader";
  state.readerMode = "plan";
  state.dayIndex = Math.max(0, Math.min(dayIndex, state.plan.length - 1));
  state.segmentIndex = Math.max(0, Math.min(segmentIndex, currentDay().segments.length - 1));
  state.sheet = false;
  persistStore({ dayIndex: state.dayIndex, segmentIndex: state.segmentIndex });
  render();
}

function goToBrowse(book = state.browseBook, chapter = state.browseChapter, segmentIndex = 0) {
  const safeBook = state.bookChapters.has(book) ? book : "Genesis";
  const safeChapter = sanitizeChapter(safeBook, chapter);
  state.view = "reader";
  state.readerMode = "browse";
  state.browseBook = safeBook;
  state.browseChapter = safeChapter;
  state.segmentIndex = Math.max(0, Math.min(segmentIndex, currentBrowseReading(safeBook, safeChapter).segments.length - 1));
  state.sheet = false;
  persistStore({
    browseBook: state.browseBook,
    browseChapter: state.browseChapter,
    browseSegmentIndex: state.segmentIndex
  });
  render();
}

function segmentIndexForVerse(book, chapter, verseNumber) {
  const reading = currentBrowseReading(book, chapter);
  const numeric = Number(verseNumber);
  const found = reading.segments.findIndex((segment) => segment.verses.some((verse) => verse.verse === numeric));
  return found >= 0 ? found : 0;
}

function nextSegment() {
  const reading = currentReading();
  if (state.segmentIndex < reading.segments.length - 1) {
    state.segmentIndex += 1;
  } else if (state.readerMode === "plan") {
    if (state.dayIndex < state.plan.length - 1) {
      markDayComplete(state.dayIndex);
      state.dayIndex += 1;
      state.segmentIndex = 0;
    }
  } else {
    moveChapter(1);
    return;
  }
  persistReaderPosition();
  render();
}

function previousSegment() {
  if (state.segmentIndex > 0) {
    state.segmentIndex -= 1;
  } else if (state.readerMode === "plan") {
    if (state.dayIndex > 0) {
      state.dayIndex -= 1;
      state.segmentIndex = currentDay().segments.length - 1;
    }
  } else {
    moveChapter(-1, true);
    return;
  }
  persistReaderPosition();
  render();
}

function persistReaderPosition() {
  if (state.readerMode === "browse") {
    persistStore({
      browseBook: state.browseBook,
      browseChapter: state.browseChapter,
      browseSegmentIndex: state.segmentIndex
    });
  } else {
    persistStore({ dayIndex: state.dayIndex, segmentIndex: state.segmentIndex });
  }
}

function moveChapter(direction, landAtEnd = false) {
  const currentBookIndex = BOOKS.indexOf(state.browseBook);
  const chapters = state.bookChapters.get(state.browseBook) || [1];
  const chapterIndex = chapters.indexOf(state.browseChapter);
  let nextBook = state.browseBook;
  let nextChapter = chapters[chapterIndex + direction];

  if (!nextChapter) {
    nextBook = BOOKS[currentBookIndex + direction];
    if (!nextBook) return;
    const nextChapters = state.bookChapters.get(nextBook) || [1];
    nextChapter = direction > 0 ? nextChapters[0] : nextChapters[nextChapters.length - 1];
  }

  state.browseBook = nextBook;
  state.browseChapter = nextChapter;
  const nextReading = currentBrowseReading(nextBook, nextChapter);
  state.segmentIndex = landAtEnd ? nextReading.segments.length - 1 : 0;
  persistReaderPosition();
  render();
}

function markDayComplete(dayIndex) {
  const completed = new Set(state.store.completedDays);
  completed.add(dayIndex + 1);
  persistStore({ completedDays: Array.from(completed).sort((a, b) => a - b) });
}

function toggleHighlight(verse) {
  const highlights = { ...state.store.highlights };
  const id = verseId(verse);
  if (highlights[id]) delete highlights[id];
  else highlights[id] = { id, reference: referenceFor(verse), text: verse.text, createdAt: new Date().toISOString() };
  persistStore({ highlights });
  render();
}

function toggleSaved(verse) {
  const savedVerses = { ...state.store.savedVerses };
  const id = verseId(verse);
  if (savedVerses[id]) delete savedVerses[id];
  else savedVerses[id] = { id, reference: referenceFor(verse), text: verse.text, createdAt: new Date().toISOString() };
  persistStore({ savedVerses });
  render();
}

function saveNote(key, value) {
  const notes = { ...state.store.notes };
  if (value.trim()) notes[key] = { key, body: value.trim(), reference: currentSegment().reference, updatedAt: new Date().toISOString() };
  else delete notes[key];
  persistStore({ notes });
  render();
}

function render() {
  if (state.loading) {
    app.innerHTML = `<main class="loading"><div class="mark"></div><p>Preparing Scripture...</p></main>`;
    return;
  }
  if (!state.plan) {
    const savedDays = state.store.planDays || 365;
    preparePlan(savedDays);
  }
  app.innerHTML = state.view === "reader" ? readerView() : homeView();
  bindEvents();
}

function homeView() {
  const completed = state.store.completedDays.length;
  const day = state.plan[state.dayIndex];
  const browseLabel = `${state.store.browseBook || state.browseBook} ${state.store.browseChapter || state.browseChapter}`;
  return `
    <main class="home">
      <section class="home-hero">
        <div class="ambient" aria-hidden="true"></div>
        <p class="eyebrow">King James Version</p>
        <h1>SANCTUM</h1>
        <p class="lede">A quiet sacred room for reading Scripture with beauty, focus, and a gentle sense of place.</p>
        <button class="primary" data-action="continue">Continue where you left off</button>
        <button class="secondary quiet-action" data-action="continue-browse">Continue in open Bible</button>
      </section>

      <section class="panel browse-panel" aria-label="Browse Scripture">
        <div class="browse-head">
          <div>
            <p class="eyebrow">Open Bible</p>
            <h2>Browse Scripture</h2>
            <p class="muted">Move freely by book and chapter, with the same quiet reader, highlights, and private reflections.</p>
          </div>
          <button class="secondary compact" data-action="toggle-browse">${state.browseOpen ? "Close" : "Open"}</button>
        </div>
        ${state.browseOpen ? browseSelector() : `<button class="chapter-start" data-action="continue-browse">Return to ${browseLabel}</button>`}
      </section>

      <section class="panel setup" aria-label="Reading path and goal">
        <div>
          <p class="eyebrow">Reading path</p>
          <h2>Canonical order</h2>
          <p class="muted">Chronological journeys can be added later. This first path begins in Genesis and moves through Revelation.</p>
        </div>

        <div class="goals" role="group" aria-label="Choose a reading goal">
          ${goalButton(90, "90 days")}
          ${goalButton(182, "6 months")}
          ${goalButton(365, "1 year")}
        </div>

        <label class="custom-goal">
          <span>Custom number of days</span>
          <input type="number" min="7" max="1000" value="${state.planDays}" data-custom-days />
        </label>

        <button class="secondary" data-action="create-plan">Begin this path</button>
      </section>

      <section class="panel today">
        <p class="eyebrow">Today</p>
        <h2>Day ${state.dayIndex + 1}</h2>
        <p>${day.reference}</p>
        <div class="meter"><span style="width:${Math.round((completed / state.plan.length) * 100)}%"></span></div>
        <p class="muted">${completed} of ${state.plan.length} days gently completed</p>
      </section>

      <section class="panel preserve">
        <h2>Preserve your journey</h2>
        <p class="muted">Your place, highlights, saved verses, and private reflections are kept on this device. When cross-device keeping is added, SANCTUM can help move this local journey into your account.</p>
      </section>
    </main>
  `;
}

function goalButton(days, label) {
  return `<button class="goal ${state.planDays === days ? "selected" : ""}" data-days="${days}">${label}</button>`;
}

function readerView() {
  const reading = currentReading();
  const segment = currentSegment();
  const progress = ((state.segmentIndex + 1) / reading.segments.length) * 100;
  return `
    <main class="reader ${segment.verses[0].poetic ? "poetic" : ""} ${state.store.showVerseNumbers ? "" : "hide-verse-numbers"}">
      <header class="reader-top">
        <button class="icon-button" data-action="home" aria-label="Return home">⌃</button>
        <div class="top-copy">
          <span>${reading.eyebrow}</span>
          <strong>${reading.title}</strong>
        </div>
        <button class="icon-button" data-action="open-sheet" aria-label="Open reflections">✦</button>
      </header>
      <div class="story-progress" aria-hidden="true"><span style="width:${progress}%"></span></div>

      <article class="scripture-card" tabindex="0">
        <p class="segment-ref">${segment.reference}</p>
        <div class="scripture-text">
          ${renderSegmentText(segment)}
        </div>
      </article>

      <button class="tap-zone left" data-action="previous" aria-label="Previous segment"></button>
      <button class="tap-zone right" data-action="next" aria-label="Next segment"></button>

      <footer class="reader-bottom">
        <button data-action="keep-place">${reading.completeLabel}</button>
        <span>${reading.progressLabel}</span>
        <button data-action="open-sheet">Reflect</button>
      </footer>

      ${state.sheet ? reflectionSheet(segment) : ""}
    </main>
  `;
}

function browseSelector() {
  return `
    <div class="browse-layout">
      ${testamentBooks("Old Testament", BOOKS.slice(0, 39))}
      ${testamentBooks("New Testament", BOOKS.slice(39))}
    </div>
    <div class="chapter-panel">
      <div class="chapter-title">
        <h3>${state.browseBook}</h3>
        <button class="chapter-start" data-action="start-browse">Read chapter ${state.browseChapter}</button>
      </div>
      <div class="chapter-grid" aria-label="Choose chapter">
        ${(state.bookChapters.get(state.browseBook) || []).map((chapter) => `
          <button class="${chapter === state.browseChapter ? "selected" : ""}" data-chapter="${chapter}">${chapter}</button>
        `).join("")}
      </div>
      <label class="verse-toggle">
        <input type="checkbox" data-verse-toggle ${state.store.showVerseNumbers ? "checked" : ""} />
        <span>Show verse numbers</span>
      </label>
      <label class="custom-goal verse-jump">
        <span>Begin at verse</span>
        <input type="number" min="1" max="${chapterVerseCount(state.browseBook, state.browseChapter)}" value="${state.browseVerse}" data-verse-jump />
      </label>
    </div>
  `;
}

function chapterVerseCount(book, chapter) {
  return state.bible.filter((verse) => verse.book === book && verse.chapter === chapter).length;
}

function testamentBooks(label, books) {
  return `
    <section class="book-list">
      <h3>${label}</h3>
      <div>
        ${books.map((book) => `
          <button class="${book === state.browseBook ? "selected" : ""}" data-book="${book}">${book}</button>
        `).join("")}
      </div>
    </section>
  `;
}

function renderSegmentText(segment) {
  const paragraphs = [];
  let current = [];
  segment.verses.forEach((verse, index) => {
    if ((verse.paragraphStart || verse.poetic) && current.length) {
      paragraphs.push(current);
      current = [];
    }
    current.push(verse);
    if (verse.poetic && index < segment.verses.length - 1) {
      paragraphs.push(current);
      current = [];
    }
  });
  if (current.length) paragraphs.push(current);

  return paragraphs.map((group) => `
    <p>
      ${group.map((verse) => {
        const id = verseId(verse);
        const highlighted = state.store.highlights[id] ? " highlighted" : "";
        const saved = state.store.savedVerses[id] ? " saved" : "";
        return `<span class="verse${highlighted}${saved}" data-verse-id="${id}"><sup>${verse.verse}</sup>${verse.html}</span>`;
      }).join(" ")}
    </p>
  `).join("");
}

function reflectionSheet(segment) {
  const reading = currentReading();
  const noteKey = `${reading.mode}-${reading.reference.replace(/\s+/g, "-").toLowerCase()}-segment-${state.segmentIndex + 1}`;
  const note = state.store.notes[noteKey]?.body || "";
  const active = segment.verses.find((verse) => verseId(verse) === state.activeVerseId) || segment.verses[0];
  const activeId = verseId(active);
  return `
    <aside class="sheet" aria-label="Private reflection">
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <div>
          <p class="eyebrow">Private reflection</p>
          <h2>${segment.reference}</h2>
        </div>
        <button class="icon-button" data-action="close-sheet" aria-label="Close reflections">×</button>
      </div>
      <div class="verse-actions">
        <button data-action="highlight-active">${state.store.highlights[activeId] ? "Unmark" : "Mark what speaks"}</button>
        <button data-action="save-active">${state.store.savedVerses[activeId] ? "Unsave" : "Save this passage"}</button>
      </div>
      <label class="verse-toggle sheet-toggle">
        <input type="checkbox" data-verse-toggle ${state.store.showVerseNumbers ? "checked" : ""} />
        <span>Show verse numbers</span>
      </label>
      <label class="note-box">
        <span>Begin your reflection</span>
        <textarea data-note-key="${noteKey}" placeholder="Write privately...">${escapeHtml(note)}</textarea>
      </label>
      <div class="saved-strip">
        ${emptyOrList("Highlights", state.store.highlights, "Mark what speaks to you")}
        ${emptyOrList("Saved", state.store.savedVerses, "Save this passage for later")}
      </div>
      <div class="journey-callout">
        <strong>Preserve your journey</strong>
        <p>Account syncing can come later. For now, this sacred trail remains quietly on this device.</p>
      </div>
    </aside>
  `;
}

function emptyOrList(title, items, empty) {
  const values = Object.values(items).slice(-3).reverse();
  if (!values.length) return `<section><h3>${title}</h3><p class="muted">${empty}</p></section>`;
  return `<section><h3>${title}</h3>${values.map((item) => `<p class="mini-ref">${item.reference}</p>`).join("")}</section>`;
}

function bindEvents() {
  document.querySelectorAll("[data-days]").forEach((button) => {
    button.addEventListener("click", () => {
      preparePlan(Number(button.dataset.days));
      render();
    });
  });

  document.querySelector("[data-custom-days]")?.addEventListener("change", (event) => {
    const days = Math.max(7, Math.min(1000, Number(event.target.value) || 365));
    preparePlan(days);
    render();
  });

  document.querySelectorAll("[data-action]").forEach((element) => {
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      const action = element.dataset.action;
      if (action === "continue" || action === "create-plan") goToReader(state.dayIndex, state.segmentIndex);
      if (action === "continue-browse") goToBrowse(state.store.browseBook || state.browseBook, state.store.browseChapter || state.browseChapter, state.store.browseSegmentIndex || 0);
      if (action === "start-browse") goToBrowse(state.browseBook, state.browseChapter, segmentIndexForVerse(state.browseBook, state.browseChapter, state.browseVerse));
      if (action === "toggle-browse") { state.browseOpen = !state.browseOpen; render(); }
      if (action === "home") { state.view = "home"; render(); }
      if (action === "next") nextSegment();
      if (action === "previous") previousSegment();
      if (action === "open-sheet") { state.sheet = true; render(); }
      if (action === "close-sheet") { state.sheet = false; render(); }
      if (action === "keep-place") {
        if (state.readerMode === "plan") markDayComplete(state.dayIndex);
        persistReaderPosition();
        render();
      }
      if (action === "highlight-active") toggleHighlight(activeVerse());
      if (action === "save-active") toggleSaved(activeVerse());
    });
  });

  document.querySelectorAll("[data-book]").forEach((button) => {
    button.addEventListener("click", () => {
      state.browseBook = button.dataset.book;
      state.browseChapter = state.bookChapters.get(state.browseBook)[0];
      state.browseVerse = 1;
      render();
    });
  });

  document.querySelectorAll("[data-chapter]").forEach((button) => {
    button.addEventListener("click", () => {
      state.browseChapter = Number(button.dataset.chapter);
      state.browseVerse = 1;
      render();
    });
  });

  document.querySelector("[data-verse-toggle]")?.addEventListener("change", (event) => {
    persistStore({ showVerseNumbers: event.target.checked });
    render();
  });

  document.querySelector("[data-verse-jump]")?.addEventListener("change", (event) => {
    state.browseVerse = Math.max(1, Math.min(chapterVerseCount(state.browseBook, state.browseChapter), Number(event.target.value) || 1));
    render();
  });

  document.querySelectorAll("[data-verse-id]").forEach((verseElement) => {
    verseElement.addEventListener("click", (event) => {
      event.stopPropagation();
      state.activeVerseId = verseElement.dataset.verseId;
      state.sheet = true;
      render();
    });
  });

  document.querySelector("[data-note-key]")?.addEventListener("change", (event) => {
    saveNote(event.target.dataset.noteKey, event.target.value);
  });

  bindGestures();
}

function activeVerse() {
  return currentSegment().verses.find((verse) => verseId(verse) === state.activeVerseId) || currentSegment().verses[0];
}

function bindGestures() {
  const reader = document.querySelector(".reader");
  if (!reader) return;
  let startX = 0;
  let startY = 0;
  reader.addEventListener("touchstart", (event) => {
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
  }, { passive: true });
  reader.addEventListener("touchend", (event) => {
    const end = event.changedTouches[0];
    const dx = end.clientX - startX;
    const dy = end.clientY - startY;
    if (Math.abs(dy) > 70 && dy < 0) {
      state.sheet = true;
      render();
    } else if (Math.abs(dx) > 60) {
      dx < 0 ? nextSegment() : previousSegment();
    }
  });
}

loadStore();
loadBible().then(() => {
  preparePlan(state.store.planDays || 365);
  render();
});
