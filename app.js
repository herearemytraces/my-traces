/* The artwork knows only the exhibition contract, never the source system. */
"use strict";
const configuration = window.TRACES_CONFIG || {};
const root = document.querySelector('#app-root');
function storage(name) { try { return window[name]; } catch { return null; } }
const local = storage('localStorage');
// A previous edition cached an unrestricted payload. Keep only the new contract.
try { local?.removeItem('traces.snapshot.v1'); } catch {}
function read(key) { try { return local?.getItem(key); } catch { return null; } }
function save(key, value) { try { local?.setItem(key, value); } catch {} }
let language = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en';
const t = key => window.TracesCopy[language][key] || window.TracesCopy.en[key] || key;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const lines = value => escape(value).replace(/\n/g,'<br>');
const feedStore = TracesFeed.createStore({url:configuration.feedUrl || '/api/exhibition',storage:local});
let observation = feedStore.read();
let baseline;
try { baseline = JSON.parse(read('traces.observation.v2')); } catch {}
let sculpture, quiet = false, timer, refreshing = false, reader = null, readerVersion = 0, opener, selectedDay = null;
const compact = window.matchMedia?.("(max-width: 1080px)");
const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const kinds = ['memory','restraint','self','question','dream','artifact','hypothesis','contradiction'];
const routeKinds = {self:'self',questions:'question',dreams:'dream',sleep:'dream',artifacts:'artifact',suppressed:'restraint','memory-echoes':'memory','inner-world':'world',hypotheses:'hypothesis',contradictions:'contradiction',calendar:'calendar',traces:'archive',statement:'about',portrait:'about',presence:'presence',live:'current',recent:'stream',new:'new'};
function publicPath(kind) { return window.TracesPublicPages?.find(page=>page.reader===kind)?.path || null; }
function syncPublicMetadata(kind) {
 const pages=window.TracesPublicPages || [];
 const pathname=location.pathname.replace(/\/+$/,'') || '/';
 const page=(kind?pages.find(item=>item.reader===kind):null) || pages.find(item=>item.path===pathname) || pages[0];
 if(!page)return;
 const siteOrigin=new URL(document.querySelector('link[rel="canonical"]')?.href || location.origin).origin;
 document.title=page.title;
 document.querySelector('meta[name="description"]')?.setAttribute('content',page.description);
 document.querySelector('meta[property="og:title"]')?.setAttribute('content',page.title);
 document.querySelector('meta[property="og:description"]')?.setAttribute('content',page.description);
 document.querySelector('meta[property="og:url"]')?.setAttribute('content',new URL(page.path,siteOrigin).href);
 document.querySelector('link[rel="canonical"]')?.setAttribute('href',new URL(page.path,siteOrigin).href);
}
function empty(key) { const value=t('empty'+key[0].toUpperCase()+key.slice(1));return value.startsWith('empty')?t('emptyGeneric'):value; }
function entries(kind) { return (observation.feed?.entries || []).filter(entry => !kind || entry.kind === kind).sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at)); }
function time(value, short = false) {
 if (!value || !Number.isFinite(Date.parse(value))) return '—';
 return new Intl.DateTimeFormat(t('locale'),short?{hour:'2-digit',minute:'2-digit'}:{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
}
function number(value) { return Number.isFinite(value) ? new Intl.NumberFormat(t('locale')).format(value) : '—'; }
function fresh(entry) { return !!baseline?.at && Date.parse(entry.published_at)>Date.parse(baseline.at); }
function provenance() {
 return `<span class="provenance">${escape(t(observation.status || 'missing'))}${observation.status==='cached' && observation.published_at ? ` · ${escape(time(observation.published_at))}`:''}</span>`;
}
function changed(key, html) {
 const target=root.querySelector(`[data-zone="${key}"] .zone-content`);
 if (target && target.artMarkup!==html) {target.artMarkup=html;target.innerHTML=html;target.classList.remove('arrived');void target.offsetWidth;target.classList.add('arrived');}
}
function readingPath(kind, date) {
 const base = publicPath(kind);
 if(base) return base + location.search;
 // Non-indexed readings keep the existing hash routes on static hosts.
 const slug = kind === 'day' ? 'traces/' + date.replaceAll('-', '/') :
   Object.keys(routeKinds).find(name => routeKinds[name] === kind);
 return `/${location.search}#/art/${slug}`;
}
function link(kind, text, className = '') {
 return `<a class="${className}" data-read="${kind}" href="${escape(readingPath(kind))}">${text}</a>`;
}
function zone(index, key) {
 const label = `<span><span class="index" aria-hidden="true">${String(index).padStart(2,'0')}</span>${escape(t(key))}</span><span aria-hidden="true">↗</span>`;
 return `<section class="zone ${key}-zone" data-zone="${key}">
   <h2 class="zone-heading">${link(key,label)}</h2>
   <div class="zone-content"${key==='current'?' aria-live="polite"':''}></div>
 </section>`;
}
function fragment(entry,key,dominant=false) {
 if(!entry)return `<p class="absence clamp">${escape(empty(key))}</p>`;
 return `<div class="trace-meta"><span>${escape(t(entry.kind))}</span><time>${escape(time(entry.published_at))}</time>${fresh(entry)?`<b>${escape(t('newMark'))}</b>`:''}</div>${dominant && entry.title ? `<p class="entry-title clamp">${escape(entry.title)}</p>`:''}<p class="${dominant?'current-text':'fragment'} clamp">${lines(entry.text)}</p>${dominant && entry.note?`<p class="secondary clamp">${lines(entry.note)}</p>`:''}`;
}
function shell() {
 const [opening, ending] = t('title').split('\n');
 return `<a class="skip" href="/${escape(location.search)}#main-content">${escape(t('skipToArtwork'))}</a>
 <header class="scene-header">
   <p class="identity"><b>BROWNYX</b><span>/</span>MY TRACES</p>
   <div class="tools">
     <select aria-label="${escape(t('languageLabel'))}"><option value="en" ${language==='en'?'selected':''}>EN</option><option value="zh" ${language==='zh'?'selected':''}>中文</option></select>
     <button data-action="quiet"></button>
     <button data-action="fullscreen"></button>
     ${link('about',escape(t('about'))+' ↗','about-button')}
   </div>
 </header>
 <main id="main-content" tabindex="-1">
   <div class="portrait">
     <div class="intro">
       <div class="title-block"><p class="eyebrow">${escape(t('edition'))}</p>
         <h1>${escape(opening)} <em>${escape(ending)}</em></h1>
       </div>
       <div class="quiet-edition"><p></p>${link('about',escape(t('about'))+' ↗','about-link')}</div>
       ${zone(1,'current')}
     </div>
     <figure class="light-body">
       <canvas id="light-canvas" aria-hidden="true"></canvas>
       <figcaption><span>${escape(t('visualNote'))}</span>${link('world',escape(t('world'))+' ↗')}</figcaption>
     </figure>
     <div class="details">${zone(2,'presence')}${zone(3,'stream')}</div>
   </div>
   <section class="time-shore" aria-label="${escape(t('calendar'))}">
     ${link('calendar',`${escape(t('openCalendar'))} ↗<span></span><i class="strip" aria-hidden="true"></i>`,'calendar-heading')}
     <div class="days"></div>
   </section>
   <div class="fragments">${kinds.map((key,index)=>zone(index+4,key)).join('')}</div>
   <p role="status" class="calendar-notice"></p>
 </main>
 <footer>
   <p class="connection" role="status"><i></i><span></span></p>
   <p class="received"></p>
   <p class="return-summary"></p>
   ${link('new','','return-note')}
   <p class="epistemic">${escape(t('epistemic'))}</p>
 </footer>
 <dialog aria-labelledby="reader-title">
   <div class="reader-tools">
     <button data-action="close" class="reader-back">← ${escape(t('back'))}</button>
     <button data-action="close" aria-label="${escape(t('closeReading'))}">×</button>
   </div>
   <div class="reader-content"></div>
 </dialog>`;
}
function returnNote() {
 if(!baseline?.at)return t('firstVisit');
 if(observation.status!=='live')return t('unknownChanges');
 const total=observation.feed?.presence?.total;
 if(Number.isFinite(total) && Number.isFinite(baseline.total) && total>=baseline.total) return total>baseline.total ? `${t('sinceVisit')} · +${number(total-baseline.total)} ${t('newTraces')}` : t('noChanges');
 const unseen=entries().filter(fresh).length;
 return unseen?`${t('sinceVisit')} · ${number(unseen)} ${t('newTraces')}`:t('unknownChanges');
}
function dateLabel(date, options = {dateStyle:'long'}) {
 return new Intl.DateTimeFormat(t('locale'),{...options,timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
}
function monthLabel(calendar) {
 if (!calendar) return '';
 return dateLabel(`${calendar.year}-${String(calendar.month).padStart(2,'0')}-01`,{year:'numeric',month:'long'});
}
function traceCount(count) {
 return `${number(count)} ${t(count===1?'trace':'traces')}`;
}
function adjacentDays(days, date) {
 const available = days.filter(day => day.count > 0);
 return [available.findLast(day => day.date < date), available.find(day => day.date > date)];
}
function dayLinks(date) {
 const days = observation.feed?.calendar.days || [];
 const [before, after] = adjacentDays(days, date);
 const neighbor = (day, key, arrow) => {
   if (!day) return '<span></span>';
   const label = dateLabel(day.date,{day:'numeric',month:'short'});
   return `<a href="${escape(readingPath('day', day.date))}" data-day="${day.date}" aria-label="${escape(t(key)+' · '+label)}">${arrow==='←'?'← ':''}${escape(label)}${arrow==='→'?' →':''}</a>`;
 };
 return `<nav class="date-links" aria-label="${escape(t('calendar'))}">${neighbor(before,'earlierDay','←')}${link('calendar',escape(t('calendar')))}${neighbor(after,'laterDay','→')}</nav>`;
}
function syncDays(container, calendar, full = false) {
 const days = calendar?.days || [];
 const existing = new Map(Array.from(container.children, node=>[node.dataset.day, node]));
 const max = Math.max(1,...days.map(day=>day.count));
 const focus = document.activeElement;
 const missing = focus?.dataset.day && container.contains(focus) && !days.some(day=>day.date===focus.dataset.day);
 if (missing) {
   const fallback = full ? root.querySelector('#reader-title') : root.querySelector('.calendar-heading');
   fallback.focus();
   root.querySelector(full ? '.reader-content .calendar-notice' : 'main .calendar-notice').textContent = t('dayRemoved');
 }
 // Removing only retired dates keeps an unchanged day focused through polling.
 const dates = new Set(days.map(day=>day.date));
 for (const [date,node] of existing) if (!dates.has(date)) node.remove();
 for (const [index,day] of days.entries()) {
   let node = existing.get(day.date);
   if (!node) {
     node = document.createElement('a');
     node.dataset.day = day.date;
     node.href = readingPath('day',day.date);
     node.className = 'day';
     node.innerHTML = `<span>${Number(day.date.slice(-2))}</span><i></i>${full?'<small></small>':''}`;
     container.insertBefore(node,container.children[index] || null);
   }
   if (node.dataset.count !== String(day.count)) {
     const label = dateLabel(day.date)+' · '+traceCount(day.count);
     node.setAttribute('aria-label',label);
     node.title = label;
     node.dataset.count = day.count;
     node.classList.toggle('published',day.count>0);
     if (full) node.querySelector('small').textContent = number(day.count);
   }
   const weight = String(day.count/max);
   if (node.style.getPropertyValue('--weight')!==weight) node.style.setProperty('--weight',weight);
   if (day.date===selectedDay && !node.hasAttribute('aria-current')) node.setAttribute('aria-current','date');
   if (day.date!==selectedDay && node.hasAttribute('aria-current')) node.removeAttribute('aria-current');
 }
}
function updateCalendar(calendar) {
 const hasDates = calendar?.days.some(day=>day.count>0);
 const shore = root.querySelector('.time-shore');
 const heading = root.querySelector('.calendar-heading');
 const label = monthLabel(calendar);
 const month = root.querySelector('.calendar-heading span');
 if (month.textContent!==label) month.textContent = label;
 const strip = root.querySelector('.strip');
 const max = Math.max(1,...(calendar?.days || []).map(day=>day.count));
 const bars = (calendar?.days || []).map(day=>`<i style="--weight:${day.count/max}"></i>`).join('');
 if (strip.artMarkup!==bars) { strip.innerHTML=bars; strip.artMarkup=bars; }
 syncDays(root.querySelector('.days'),calendar);
 if (!hasDates && document.activeElement===heading) {
   root.querySelector('main .calendar-notice').textContent = t('dayRemoved');
   root.querySelector('#main-content').focus();
 }
 shore.hidden = !hasDates;
 if (reader==='calendar') {
   const title = root.querySelector('#reader-title');
   const text = hasDates ? label : t('calendar');
   if (title.textContent!==text) title.textContent = text;
   root.querySelector('.calendar-note').textContent = t(hasDates?'calendarNote':'calendarUnknown');
   syncDays(root.querySelector('.calendar-full'),hasDates?calendar:null,true);
   root.querySelector('.archive-link').hidden = !entries().length;
 }
}
function parameterMarkup() {
 const presence = observation.feed?.presence || {};
 const rows = [
   ['mode',presence.mode ?? '—'],
   ['age',number(presence.age_days)],
   ['total',number(presence.total)],
   ['artifacts',number(presence.artifacts)],
 ];
 const parameters = rows.map(([key,value]) =>
   `<div><dt>${escape(t(key))}</dt><dd title="${escape(value)}">${escape(value)}</dd></div>`
 ).join('');
 const sleeping = presence.is_sleeping;
 const raw = typeof sleeping==='boolean' ? String(sleeping) : '—';
 // Keep the published boolean available in the full reading alongside its interface label.
 const label = typeof sleeping==='boolean' ? t(sleeping?'sleeping':'awake') : null;
 const explanation = label ? `<dd class="sleep-label" title="${escape(label)}">${escape(label)}</dd>` : '';
 return `<dl>${parameters}<div><dt>${escape(t('sleep'))}</dt>${explanation}<dd title="${raw}">${raw}</dd></div></dl>`;
}
function render() {
 const feed = observation.feed;
 const all = entries();
 const quietEdition = !feed?.current && !all.length;
 const portrait = root.querySelector('.portrait');
 portrait.dataset.empty = String(quietEdition);
 root.querySelector('.quiet-edition').hidden = !quietEdition;
 root.querySelector('.quiet-edition p').textContent = feed ? t('emptyEdition') : t(observation.error?'unavailable':'connecting');
 root.querySelector('.about-button').hidden = quietEdition;
 root.querySelector('.current-zone').hidden = quietEdition;
 root.querySelector('.details').hidden = quietEdition || !(feed?.presence || all.length);
 root.querySelector('.presence-zone').hidden = !feed?.presence;
 root.querySelector('.stream-zone').hidden = !all.length;
 const world = all.some(entry=>entry.kind==='world');
 root.querySelector('figcaption a').hidden = !world;
 root.querySelector('figcaption span').hidden = world || quietEdition;
 changed('current',fragment(feed?.current,'current',true)+provenance());
 changed('presence',parameterMarkup());
 changed('stream',`<ol class="flow">${all.slice(0,3).map(entry=>`<li class="${fresh(entry)?'fresh':''}"><time>${escape(time(entry.published_at,true))}</time><div><span>${escape(t(entry.kind))}</span><p>${escape(entry.text)}</p></div></li>`).join('')}</ol>`);
 let visible = 0;
 for(const kind of kinds) {
   const entry = all.find(item=>item.kind===kind);
   root.querySelector(`[data-zone="${kind}"]`).hidden = !entry;
   if (!entry) continue;
   visible++;
   changed(kind,fragment(entry,kind));
 }
 root.querySelector('.fragments').hidden = !visible;
 updateCalendar(feed?.calendar);
 const connection = root.querySelector('.connection');
 connection.dataset.status = observation.status;
 connection.hidden = !feed;
 const status = t(observation.error?'offline':observation.status);
 if (connection.querySelector('span').textContent !== status) connection.querySelector('span').textContent = status;
 const note = root.querySelector('.return-note');
 note.hidden = !baseline?.at || quietEdition || !all.some(fresh);
 note.textContent = returnNote()+' ↗';
 const summary = root.querySelector('.return-summary');
 summary.hidden = !baseline?.at || quietEdition || !note.hidden;
 summary.textContent = returnNote();
 const received = root.querySelector('.received');
 received.hidden = !observation.received_at;
 received.textContent = `${t('received')} · ${time(observation.received_at)}`;
 sculpture?.setPublication(feed || {current:null,entries:[]});
 if(!document.hidden && observation.status==='live')save('traces.observation.v2',JSON.stringify({at:observation.received_at,total:feed.presence?.total,ids:all.map(entry=>entry.id)}));
}
function updateTools() {
 const still = motionPreference?.matches;
 const pause = root.querySelector('[data-action="quiet"]');
 pause.disabled = Boolean(still);
 pause.dataset.still = String(Boolean(still || quiet));
 pause.textContent = t(still?'still':quiet?'resume':'pause');
 pause.title = t(still?'reducedMotion':quiet?'resumeMotion':'pauseMotion');
 const screen = root.querySelector('[data-action="fullscreen"]');
 screen.hidden = !document.fullscreenEnabled;
 screen.textContent = t(document.fullscreenElement?'exit':'full');
}
// Keep the calendar immediately after the featured text in touch and keyboard order.
function placeCalendar() {
 const shore = root.querySelector('.time-shore');
 const hadFocus = document.activeElement && shore.contains(document.activeElement);
 if (compact?.matches) root.querySelector('.details').before(shore);
 else root.querySelector('.portrait').after(shore);
 if (hadFocus) root.querySelector('.calendar-heading').focus();
}
function mount() {
 sculpture?.destroy();
 document.documentElement.lang=language==='zh'?'zh-Hans':'en';
 document.querySelector('meta[property="og:locale"]')?.setAttribute('content',language==='zh'?'zh_CN':'en_US');
 root.innerHTML=shell();
 placeCalendar();
 updateTools();
 sculpture=TracesLight.create(root.querySelector('canvas'));
 sculpture.setPaused?.(quiet);
 root.querySelector('dialog').addEventListener('cancel',event=>{
   event.preventDefault();
   exitReading();
 });
 render();
}
function article(entry) {
 return `<article><p class="trace-meta">${escape(t(entry.kind))} <time>${escape(time(entry.published_at))}</time>${fresh(entry)?`<b>${escape(t('newMark'))}</b>`:''}</p>${entry.title?`<h3>${escape(entry.title)}</h3>`:''}<p class="reading-text">${lines(entry.text)}</p>${entry.note?`<p class="secondary">${lines(entry.note)}</p>`:''}</article>`;
}
function showReader(kind, custom) {
 const dialog = root.querySelector('dialog');
 reader = kind;
 let title = t(kind), content;
 if (custom) { title=custom.title; content=custom.content; }
 else if (kind==='about') {
   title=t('aboutTitle');
   content=['aboutP1','aboutP2','aboutP3','aboutP4','aboutP5','aboutP6'].map(key=>`<p>${escape(t(key))}</p>`).join('');
 } else if (kind==='calendar') {
   content = `<p class="calendar-note"></p><p class="calendar-notice" role="status"></p><div class="calendar-full"></div>${link('archive',escape(t('archive'))+' ↗','archive-link')}`;
 } else if (kind==='presence') {
   content = `<div class="presence-reader">${parameterMarkup()}</div><p class="secondary">${escape(t('originalNote'))}</p>`;
 } else {
   const selected = kind==='current' ? (observation.feed?.current ? [observation.feed.current] : [])
     : kind==='new' ? entries().filter(fresh) : entries(kind==='archive'||kind==='stream'?null:kind);
   const message = observation.feed ? empty(kind) : t(observation.error?'unavailable':'connecting');
   content = selected.map(article).join('') || `<p class="empty-reader">${escape(message)}</p>`;
 }
 const source = kind==='about' ? '' : custom?.provenance ?? provenance();
 dialog.querySelector('.reader-content').innerHTML=`<p class="eyebrow">MY TRACES / ${escape(t(kind==='calendar'?'calendar':kind==='day'?'selectedDate':'reading'))}</p><h2 id="reader-title" tabindex="-1">${lines(title)}</h2>${source}${content}`;
 if (kind==='calendar') updateCalendar(observation.feed?.calendar);
 if (!dialog.open) dialog.showModal();
 root.classList.add('reading');
 dialog.scrollTop = 0;
 const day = kind==='calendar' && selectedDay && dialog.querySelector(`[data-day="${selectedDay}"]`);
 if (day) day.focus();
 else dialog.querySelector('h2').focus({preventScroll:true});
}
async function showDay(date) {
 selectedDay = date;
 const version = ++readerVersion;
 showReader('day',{title:dateLabel(date),provenance:'',content:`<div class="day-links">${dayLinks(date)}</div><p class="day-status provenance" role="status">${escape(t('loadingDay'))}</p><div class="day-reading"></div>`});
 updateCalendar(observation.feed?.calendar);
 const reading = root.querySelector('.day-reading');
 const status = root.querySelector('.day-status');
 try {
   const url = new URL(configuration.feedUrl||'/api/exhibition',location.origin);
   url.searchParams.set('date',date);
   const feed = await TracesFeed.request(url.href,{timeoutMs:8000});
   if (version!==readerVersion || reader!=='day') return;
   status.textContent = t('dayArchive')+' · '+traceCount(feed.entries.length);
   reading.innerHTML = feed.entries.map(article).join('') || `<p>${escape(t('noDay'))}</p>`;
 } catch {
   if(version===readerVersion && reader==='day') status.textContent=t('dayUnavailable');
 }
}
function readingRoute(pathname, hash) {
 const path = hash.startsWith('#/') ? hash.slice(1) : pathname;
 const segments = path.split('?')[0].split('/').filter(Boolean);
 if (segments[0]!=='art') return {};
 if (segments[1]==='traces' && segments.length===5) {
   const date = segments.slice(2).join('-');
   if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date) return {kind:'day',date};
   return {};
 }
 const key = segments[1];
 return {kind:Object.hasOwn(routeKinds,key) ? routeKinds[key] : null};
}
function route() {
 const nextLanguage = new URLSearchParams(location.search).get('lang')==='zh' ? 'zh' : 'en';
 if (language!==nextLanguage) {
   language=nextLanguage;
   reader = null;
   mount();
 }
 const {kind,date} = readingRoute(location.pathname,location.hash);
 const dialog = root.querySelector('dialog');
 syncPublicMetadata(kind==='day'?'calendar':kind);
 if (kind==='day') { showDay(date); return; }
 readerVersion++;
 if (kind) { showReader(kind); return; }
 if (!dialog.open) return;
 const fallback = root.querySelector(`main [data-read="${reader==='day'?'calendar':reader}"]`);
 reader = null;
 dialog.close();
 root.classList.remove('reading');
 const origin = [opener,fallback,root.querySelector('#main-content')].find(node=>node?.isConnected && node.getClientRects().length);
 origin?.focus();
 opener = null;
}
function navigate(link) {
 for (const note of root.querySelectorAll('.calendar-notice')) note.textContent = '';
 const destination = new URL(link.href,location.origin);
 if (reader) history.replaceState(history.state,'',destination);
 else {
   opener = link;
   history.pushState({fromScene:true},'',destination);
 }
 route();
}
function exitReading() {
 if (history.state?.fromScene) history.back();
 else {
   history.replaceState(null,'','/'+location.search);
   route();
 }
}
function schedule() {clearTimeout(timer);if(!document.hidden)timer=setTimeout(refresh,30000);}
async function refresh() {
 if(refreshing || document.hidden)return;
 refreshing=true;
 try {observation=await feedStore.refresh();render();}finally{refreshing=false;schedule();}
}
root.addEventListener('click',event=>{
 if (event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
 const target = event.target.closest('button');
 const link = event.target.closest('a[data-read],a[data-day]');
 const zone = event.target.closest('.zone');
 if (link || (zone && window.getSelection()?.type!=='Range')) {
   event.preventDefault();
   navigate(link || zone.querySelector('a[data-read]'));
   return;
 }
 if (target?.dataset.action==='close') exitReading();
 if (target?.dataset.action==='quiet') { quiet=!quiet; sculpture.setPaused?.(quiet); updateTools(); }
 if (target?.dataset.action==='fullscreen') {
   const action = document.fullscreenElement?document.exitFullscreen():root.requestFullscreen?.();
   action?.catch(()=>{});
 }
 if (event.target===root.querySelector('dialog')) {
   const rect=event.target.getBoundingClientRect();
   if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom) exitReading();
 }
});
root.addEventListener('change',event=>{
 if(!event.target.matches('select'))return;
 language=event.target.value==='zh'?'zh':'en';
 const url=new URL(location.href);
 url.searchParams.set('lang',language);
 history.replaceState(history.state,'',url);
 mount();
 root.querySelector('select').focus();
});
document.addEventListener('fullscreenchange',updateTools);
motionPreference?.addEventListener?.('change',updateTools);
compact?.addEventListener?.('change',placeCalendar);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else refresh();});
window.addEventListener('online',refresh);
window.addEventListener('popstate',route);
window.addEventListener('hashchange',()=>{
 const target = readingRoute(location.pathname,location.hash);
 if (target.kind!==reader || (target.kind==='day' && target.date!==selectedDay)) route();
});
mount();route();
async function start(){
 await refresh();
 if (reader==='day') {
   const links = root.querySelector('.day-links');
   const markup = dayLinks(selectedDay);
   if (links.innerHTML!==markup) {
     const hadFocus = links.contains(document.activeElement);
     links.innerHTML=markup;
     if (hadFocus) links.querySelector('[data-read=calendar]').focus();
   }
 } else if (reader && reader!=='about' && reader!=='calendar') showReader(reader);
}
start();
