'use strict';
const $ = id => document.getElementById(id);
const el = (tag, value, cls) => {const node = document.createElement(tag); if (value) node.textContent = value; if (cls) node.className = cls; return node;};
const storageKey = `ai-daily:saved:${location.pathname}`;
let saved = new Map(), editions = [], active = null, selectedTab = 'today', loading = false;
try {saved = new Map(JSON.parse(localStorage.getItem(storageKey) || '[]'));} catch (_) { /* Storage can be unavailable. */ }
const tabStorageKey = `ai-daily:tab:${location.pathname}`;
try {const tab = sessionStorage.getItem(tabStorageKey); if (['today', 'editions', 'saved'].includes(tab)) selectedTab = tab;} catch (_) { /* Navigation still works without storage. */ }
function selectTab(tab){selectedTab = tab;try {sessionStorage.setItem(tabStorageKey, tab);} catch (_) { /* Keep selection for this page. */ }}
function remember(){try {localStorage.setItem(storageKey, JSON.stringify([...saved].slice(-100)));} catch (_) { $('status').textContent = 'Device storage is unavailable; bookmarks last for this session.'; }}
function sourceUrl(raw){try {const url = new URL(raw); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;} catch (_) {return null;}}
function card(story, key, featured){
  const node = el('article', '', `story${featured ? ' featured' : ''}`);
  node.append(el('div', story.links?.[0]?.source || 'AI briefing', 'source'), el('h3', story.headline));
  for (const paragraph of String(story.summary || '').split(/\n+/).filter(Boolean)) node.append(el('p', paragraph));
  const links = el('div', '', 'links');
  for (const link of story.links || []) {const url = sourceUrl(link.url); if (!url) continue; const a = el('a', `${link.source || 'Source'} ↗`); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; links.append(a);}
  const button = el('button', saved.has(key) ? 'Saved ✓' : 'Save story', 'bookmark'); button.type = 'button'; button.setAttribute('aria-pressed', String(saved.has(key)));
  button.onclick = () => {if (saved.has(key)) saved.delete(key); else saved.set(key, story); remember(); render();}; node.append(links, button); return node;
}
function formatDate(value, options){return new Intl.DateTimeFormat('en-US', {...options, timeZone:'America/Chicago'}).format(new Date(`${value}T12:00:00-06:00`));}
function renderEditionWidgets(){
  const scroll = $('edition-widgets').scrollLeft;
  $('editions').hidden = selectedTab !== 'editions';
  $('edition-widgets').replaceChildren();
  if (selectedTab !== 'editions') return;
  for (const edition of editions) {
    const button = el('button', '', 'edition-widget');button.type = 'button';
    button.setAttribute('aria-pressed', String(edition.date === active?.date));button.setAttribute('aria-controls', 'stories');
    button.setAttribute('aria-label', `Open ${formatDate(edition.date, {dateStyle:'full'})} edition`);
    button.append(el('span', formatDate(edition.date, {weekday:'long'}), 'widget-weekday'),
      el('span', formatDate(edition.date, {month:'short', day:'numeric'}), 'widget-date'),
      el('span', formatDate(edition.date, {year:'numeric'}), 'widget-year'),
      el('span', edition.sample ? 'Sample Edition' : 'Daily Briefing', 'widget-label'));
    button.onclick = () => {active = edition;render();const target = [...$('edition-widgets').children].find(item => item.getAttribute('aria-pressed') === 'true');if(target)target.focus({preventScroll:true});};
    $('edition-widgets').append(button);
  }
  $('edition-widgets').scrollLeft = scroll;
  if (!editions.length) $('edition-widgets').append(el('p', 'Your published editions will appear here.'));
}
function render(){
  $('stories').replaceChildren(); $('brief').replaceChildren(); $('topics').replaceChildren();
  for (const [id, tab] of [['today', 'today'], ['editions-nav', 'editions'], ['saved-nav', 'saved']]) {if (tab === selectedTab) $(id).setAttribute('aria-current', 'page'); else $(id).removeAttribute('aria-current');}
  renderEditionWidgets();
  notice(!navigator.onLine ? 'Offline · showing downloaded editions.' : active?.sample ? 'Sample edition · fictional stories for preview.' : active?.quality === 'raw_headlines' ? 'AI summaries are unavailable for this edition; source headlines are shown.' : '');
  if (selectedTab === 'saved') {
    $('edition-date').textContent = 'Saved Stories';
    const group = el('section', '', 'category'), grid = el('div', '', 'grid');group.append(el('h2', 'Your Saved Stories'));for (const [key, story] of saved) grid.append(card(story, key, false));group.append(grid);if (!saved.size) group.append(el('p', 'Save a story to keep it here on this device.'));$('stories').append(group);return;
  }
  if (!active) {$('edition-date').textContent = selectedTab === 'editions' ? 'Editions' : 'Your Daily Briefing';$('stories').append(el('p', 'Your first briefing is on its way. Check back after the next weekday edition.'));return;}
  $('edition-date').textContent = formatDate(active.date, {month:'long', day:'numeric'});
  if (active.tldr) $('brief').append(el('h2', 'The Big Picture'), el('p', active.tldr));
  let index = 0;for (const section of active.sections || []) {const group = el('section', '', 'category'), grid = el('div', '', 'grid');group.id = `topic-${index}`;const topic = el('a', section.name);topic.href = `#${group.id}`;$('topics').append(topic);group.append(el('h2', section.name));for (const story of section.stories || []) {const key = `${active.date}:${index++}:${story.headline}`;grid.append(card(story, key, index === 1));}group.append(grid);$('stories').append(group);}
}
function notice(message){$('reader-notice').textContent = message;$('reader-notice').hidden = !message;}
async function load(){
  if (loading) return;
  loading = true;
  try {
    const response = await fetch('./data/editions.json', {cache:'no-cache'});if (!response.ok) throw Error();
    const data = await response.json();if (data.version !== 1 || !Array.isArray(data.editions)) throw Error();
    editions = data.editions;active = (selectedTab === 'today' ? editions[0] : editions.find(e => e.date === active?.date) || editions[0]) || null;
    $('status').textContent = active ? `Edition ${active.date} loaded.` : 'Updates arrive Monday–Friday.';
    render();
  } catch (_) {
    if(!active)render();
    notice('The briefing could not update. Showing downloaded stories when available.');
  } finally {loading = false;}
}
$('saved-nav').onclick = () => {selectTab('saved');render();window.scrollTo({top:0,behavior:'smooth'});};
$('editions-nav').onclick = () => {selectTab('editions');render();load();};
$('today').onclick = () => {selectTab('today');active = editions[0] || null;render();load();};
window.addEventListener('online', load);
window.addEventListener('offline', () => notice('Offline · showing downloaded editions.'));
window.addEventListener('focus', load);
document.addEventListener('visibilitychange', () => {if(document.visibilityState === 'visible')load();});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
load();
