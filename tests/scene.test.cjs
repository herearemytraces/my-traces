const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Feed = require("../public-feed.js");
const Copy = require("../i18n.js");
const Pages = require("../public-pages.js");

const PUBLISHED = "2026-10-05T08:00:00.000Z";
const RECEIVED = "2026-10-05T09:00:00.000Z";
const prose = {
  title: "An untouched <em>title</em> & \"quotation\"",
  text: "An original thought: <script>example()</script>\n中文原文 & 'unchanged words'.",
  note: "An original note\nwith <img src=x onerror=example()>.",
};
const item = () => ({ id: "a0123456789abcde", kind: "thought", ...prose, published_at: PUBLISHED });
const payload = () => ({
  schema: Feed.SCHEMA,
  language: "original",
  published_at: PUBLISHED,
  current: item(),
  entries: [item()],
  calendar: { year: 2026, month: 10, days: [{ date: "2026-10-05", count: 1 }] },
  presence: { mode: "reflecting<&\"'", is_sleeping: false, age_days: 18, total: 2810, artifacts: 2 },
});
const memory = initial => {
  const contents = new Map(Object.entries(initial || {}));
  return { getItem: key => contents.get(key) ?? null, setItem: (key, value) => contents.set(key, value), contents };
};
const response = value => ({ ok: true, json: async () => value });

// Execute the actual view helpers before browser event wiring. These string sinks
// collect render output; they do not emulate layout, native dialogs or a browser.
const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
const wiring = source.indexOf("root.addEventListener(");
assert.ok(wiring > 0, "view helpers must precede browser event wiring");
function scene(language, publication, options = {}) {
  const storage = options.storage || memory({
    [Feed.CACHE_KEY]: JSON.stringify({ version: 1, feed: publication, received_at: RECEIVED }),
  });
  const sinks = new Map();
  let nextId = 0;
  function sink(selector) {
    if (!sinks.has(selector)) sinks.set(selector, {
      innerHTML: "", textContent: "", dataset: {}, offsetWidth: 0,
      classList: { add() {}, remove() {}, toggle() {} },
      children: [], attributes: new Map(),
      style: { getPropertyValue(key) { return this[key]; }, setProperty(key, value) { this[key] = value; } },
      setAttribute(key, value) { this.attributes.set(key, value); },
      hasAttribute(key) { return this.attributes.has(key); },
      removeAttribute(key) { this.attributes.delete(key); },
      insertBefore(node, next) {
        this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
        node.remove = () => this.children.splice(this.children.indexOf(node), 1);
      },
      contains(node) { return this.children.includes(node); },
      focus() { context.document.activeElement = this; },
      querySelector: child => sink(selector + " " + child),
      addEventListener() {}, close() {}, after() {}, before() {},
    });
    return sinks.get(selector);
  }
  const root = { querySelector: sink, querySelectorAll: () => [], addEventListener() {} };
  const window = { TracesCopy: Copy, TracesPublicPages: Pages, localStorage: storage, addEventListener() {} };
  const context = vm.createContext({
    window,
    document: { createElement: tag => sink(tag + ++nextId), hidden: false, documentElement: {}, addEventListener() {}, querySelector: selector => selector === "#app-root" ? root : null },
    location: { search: "?lang=" + language, pathname: "/", hash: "#/art", origin: "https://example.test" },
    TracesFeed: options.feed || Feed,
    TracesLight: { create: () => ({ setPublication() {} }) },
    Intl, URL, URLSearchParams,
    setTimeout: () => 1, clearTimeout() {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
  });
  vm.runInContext(source.slice(0, wiring), context, { filename: "app.js" });
  return {
    context, storage,
    evaluate: expression => vm.runInContext(expression, context),
    start: () => vm.runInContext(source.slice(wiring), context, { filename: "app.js" }),
    render() { vm.runInContext("render()", context); },
    zone: name => sink(`[data-zone="${name}"] .zone-content`).innerHTML,
    markup: () => [...sinks.values()].map(value => value.innerHTML + value.textContent).join("\n"),
  };
}
function decodePresentation(value) {
  return value.replace(/<br>/g, "\n").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
function content(html, expression) {
  const match = html.match(expression);
  assert.ok(match, "expected publication text container");
  return decodePresentation(match[1]);
}

test("first visit keeps publication and calendar unreceived until the exhibition responds", async () => {
  const storage = memory();
  const requests = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const fetchImpl = url => {
    requests.push(url);
    if (url === "/api/exhibition") return pending;
    const placeholder = fs.readFileSync(path.join(__dirname, "../assets/fallback-snapshot.json"), "utf8");
    return Promise.resolve(response(JSON.parse(placeholder)));
  };
  const feed = {
    createStore: options => Feed.createStore({ ...options, fetchImpl }),
    request: (url, options) => Feed.request(url, { ...options, fetchImpl }),
  };
  const view = scene("en", null, { storage, feed });
  const startup = view.start();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ["/api/exhibition"]);
    assert.ok(view.zone("current").includes(Copy.en.missing));
    assert.equal(view.evaluate("root.querySelector('.calendar-heading span').textContent"), "");
    assert.equal(view.evaluate("observation.published_at"), null);
    assert.equal(storage.getItem("traces.observation.v2"), null);
  } finally {
    finish(response(payload()));
    await startup;
  }
  assert.equal(view.evaluate("observation.status"), "live");
  assert.equal(view.evaluate("observation.published_at"), PUBLISHED);
  assert.equal(JSON.parse(storage.getItem("traces.observation.v2")).total, payload().presence.total);
});

test("only English and Chinese interfaces exist, and absence describes what is on view", () => {
  assert.deepEqual(Object.keys(Copy).sort(), ["en", "zh"]);
  assert.deepEqual(Object.keys(Copy.en).sort(), Object.keys(Copy.zh).sort());
  for (const key of ["emptyCurrent", "emptyGeneric", "emptySelf", "emptyQuestion", "emptyDream", "emptyArtifact", "emptyMemory", "emptyRestraint", "emptyHypothesis", "emptyContradiction", "emptyWorld", "noDay", "calendarUnknown"]) {
    assert.match(Copy.en[key], /on view/, key);
    assert.match(Copy.zh[key], /此版本中未展示/, key);
  }
});

for (const language of ["en", "zh"]) {
  test(`${language} scene and reading preserve original prose while escaping source markup`, () => {
    const view = scene(language, payload());
    const article = view.evaluate("article(observation.feed.current)");
    const fragment = view.evaluate("fragment(observation.feed.current, 'current', true)");
    assert.equal(content(article, /<h3>([\s\S]*?)<\/h3>/), prose.title);
    assert.equal(content(article, /class="reading-text">([\s\S]*?)<\/p>/), prose.text);
    assert.equal(content(article, /class="secondary">([\s\S]*?)<\/p>/), prose.note);
    assert.equal(content(fragment, /class="entry-title clamp">([\s\S]*?)<\/p>/), prose.title);
    assert.equal(content(fragment, /class="current-text clamp">([\s\S]*?)<\/p>/), prose.text);
    assert.equal(content(fragment, /class="secondary clamp">([\s\S]*?)<\/p>/), prose.note);
    assert.doesNotMatch(article + fragment, /<(?:script|img|em)\b/i);
    assert.match(article, /&lt;script&gt;/);
    assert.match(article, /&lt;img /);
    assert.equal(view.evaluate("observation.feed.current.text"), prose.text);
  });

  test(`${language} presence keeps original mode and boolean values rather than translating them`, () => {
    for (const is_sleeping of [false, true]) {
      const publication = payload();
      publication.presence.is_sleeping = is_sleeping;
      const view = scene(language, publication);
      view.render();
      const cells = [...view.zone("presence").matchAll(/<dd\b([^>]*)>([\s\S]*?)<\/dd>/g)];
      const values = cells.map(match => decodePresentation(match[2]));
      assert.equal(values[0], publication.presence.mode);
      assert.equal(values.at(-2), Copy[language][is_sleeping ? "sleeping" : "awake"]);
      assert.equal(values.at(-1), String(is_sleeping));
      for (const [index, cell] of cells.entries()) {
        const title = cell[1].match(/\btitle="([^"]*)"/);
        assert.ok(title, "each presence value exposes its complete original in the title attribute");
        assert.equal(decodePresentation(title[1]), values[index]);
      }
      assert.match(cells[0][1], /&lt;&amp;&quot;&#39;/);
      assert.doesNotMatch(view.zone("presence"), /<dd\b[^>]*>reflecting</);
      assert.equal(view.evaluate("observation.feed.presence.is_sleeping"), is_sleeping);
    }
  });
}

test("unrecognized source structures reach neither view helpers nor newly written browser cache", async () => {
  const publication = payload();
  publication.extra = { text: "UNSELECTED_TOP" };
  publication.current.extra = { text: "UNSELECTED_CURRENT" };
  publication.entries[0].extra = { text: "UNSELECTED_ENTRY" };
  publication.presence.extra = "UNSELECTED_PRESENCE";
  publication.calendar.extra = "UNSELECTED_CALENDAR";
  publication.calendar.days[0].extra = "UNSELECTED_DAY";
  const storage = memory();
  const transport = Feed.createStore({ storage, fetchImpl: async () => response(publication), now: () => RECEIVED });
  await transport.refresh();
  assert.doesNotMatch(storage.getItem(Feed.CACHE_KEY), /UNSELECTED_/);
  for (const language of ["en", "zh"]) {
    const view = scene(language, null, { storage });
    view.render();
    const article = view.evaluate("article(observation.feed.current)");
    assert.doesNotMatch(view.markup() + article + view.evaluate("JSON.stringify(observation.feed)"), /UNSELECTED_/);
    assert.equal(content(article, /class="reading-text">([\s\S]*?)<\/p>/), prose.text);
  }
});

test("unsupported publication kinds cannot replace or appear beside an approved cached edition", async () => {
  const storage = memory();
  let publication = payload();
  const transport = Feed.createStore({ storage, fetchImpl: async () => response(publication), now: () => RECEIVED });
  await transport.refresh();
  publication = payload();
  publication.entries.push({ ...item(), id: "b0123456789abcde", kind: "unsupported-kind", text: "UNSELECTED_UNSUPPORTED_KIND" });
  const failed = await transport.refresh();
  assert.equal(failed.status, "cached");
  assert.equal(failed.feed.entries.length, 1);
  assert.doesNotMatch(storage.getItem(Feed.CACHE_KEY), /UNSELECTED_|unsupported-kind/);
  const view = scene("zh", null, { storage });
  view.render();
  assert.doesNotMatch(view.markup(), /UNSELECTED_|unsupported-kind/);
});

test("an absent current fragment is not reconstructed from an older archive entry", () => {
  const publication = payload();
  publication.current = null;
  for (const language of ["en", "zh"]) {
    const view = scene(language, publication);
    view.render();
    assert.match(view.zone("current"), /class="absence clamp"/);
    assert.ok(view.zone("current").includes(Copy[language].emptyCurrent));
    assert.doesNotMatch(view.zone("current"), /An original thought/);
    assert.match(view.zone("stream"), /An original thought/);
  }
});

test("offline editions report unknown changes rather than a fabricated zero", () => {
  const storage = memory({
    [Feed.CACHE_KEY]: JSON.stringify({ version: 1, feed: payload(), received_at: RECEIVED }),
    "traces.observation.v2": JSON.stringify({ at: "2026-10-04T09:00:00.000Z", total: 2810 }),
  });
  for (const language of ["en", "zh"]) {
    const view = scene(language, null, { storage });
    assert.equal(view.evaluate("returnNote()"), Copy[language].unknownChanges);
  }
});

test("an empty edition has one statement and no unavailable archive controls", () => {
  const view = scene("en", { ...payload(), entries: [], current: null, calendar: { year: 2026, month: 10, days: [] } });
  view.render();
  assert.equal(view.evaluate("root.querySelector('.quiet-edition p').textContent"), Copy.en.emptyEdition);
  for (const selector of [".time-shore", ".current-zone", ".details", ".fragments", ".return-note"]) {
    assert.equal(view.evaluate("root.querySelector('" + selector + "').hidden"), true);
  }
  assert.equal(view.evaluate("root.querySelector('.quiet-edition').hidden"), false);
});

test("dates remain accessible when only earlier readings have been published", () => {
  const view = scene("zh", { ...payload(), entries: [], current: null });
  view.render();
  assert.equal(view.evaluate("root.querySelector('.time-shore').hidden"), false);
  assert.equal(view.evaluate("root.querySelector('.days').children[0].href"), "/?lang=zh#/art/traces/2026/10/05");
});

test("readings preserve language and resolve canonical and legacy addresses", () => {
  const view = scene("zh", payload());
  for (const page of Pages.slice(1)) {
    assert.equal(view.evaluate("readingPath('" + page.reader + "')"), page.path + "?lang=zh");
    assert.equal(view.evaluate("readingRoute('" + page.path + "','').kind"), page.reader);
    assert.equal(view.evaluate("readingRoute('/','#"+ page.path +"').kind"), page.reader);
  }
  for (const kind of ["current", "presence", "new", "hypothesis", "contradiction", "stream"]) {
    const hash = new URL(view.evaluate("readingPath('" + kind + "')"), "https://example.test").hash;
    assert.equal(view.evaluate("readingRoute('/','" + hash + "').kind"), kind);
  }
  assert.equal(view.evaluate("readingRoute('/','#/art/traces/2026/10/05').date"), "2026-10-05");
  assert.equal(view.evaluate("readingRoute('/art/traces/2026/02/30','').date"), undefined);
  assert.equal(view.evaluate("readingRoute('/art/toString','').kind"), null);
});

test("calendar updates counts in place and moves focus when a day disappears", () => {
  const view = scene("en", payload());
  view.render();
  const day = view.evaluate("root.querySelector('.days').children[0]");
  day.focus();
  view.render();
  assert.equal(view.evaluate("document.activeElement"), day);
  view.evaluate("updateCalendar({year:2026, month:10, days:[{date:'2026-10-02',count:1},{date:'2026-10-05',count:3}]})");
  assert.equal(view.evaluate("root.querySelector('.days').children[1]"), day);
  assert.equal(day.attributes.get("aria-label"), "5 October 2026 · 3 traces");
  view.evaluate("updateCalendar({year:2026, month:10, days:[{date:'2026-10-02',count:1}]})");
  assert.equal(view.evaluate("document.activeElement === root.querySelector('.calendar-heading')"), true);
  assert.equal(view.evaluate("root.querySelector('main .calendar-notice').textContent"), Copy.en.dayRemoved);
});

test("previous and next links skip days with no publications", () => {
  const view = scene("en", payload());
  const days = [0, 3, 0, 5, 0, 0, 1].map((count,index) => ({ date: "2026-10-0" + (index + 1), count }));
  view.context.days = days;
  assert.equal(view.evaluate("adjacentDays(days,'2026-10-04')[0].date"), "2026-10-02");
  assert.equal(view.evaluate("adjacentDays(days,'2026-10-04')[1].date"), "2026-10-07");
  assert.equal(view.evaluate("adjacentDays(days,'2026-10-07')[1]"), undefined);
});

test("missing sleep data never implies an awake or sleeping state", () => {
  const publication = payload();
  delete publication.presence.is_sleeping;
  for (const language of ["en", "zh"]) {
    const view = scene(language, publication);
    view.render();
    assert.doesNotMatch(view.zone("presence"), /sleep-label/);
    assert.ok(view.zone("presence").includes('<dd title="—">—</dd>'));
  }
});
