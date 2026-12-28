// What's new (#988), run at once with the other smokes (header in smoke.mjs), signed in as the team's PM: the card in the
// corner and what keeps it away, the page with every entry, and what counts as read.
import {settle, until} from './lib.mjs';
import {ok, smoke} from './smoke-page.mjs';

const PAT = 'pat@demo.example', JSON_H = {'Content-Type': 'application/json'};

await smoke(async ({$, $$, d, w, press, typeTo, api}) => {
  // The first page set Pat's start back to 0, as someone who was here before What's new.
  $('#note-x').click(); await until(() => $('#news-card'), 'the card');
  ok(/^\d+ new updates$/.test($('.news-t').textContent) && $('#news-btn').getAttribute('aria-label').startsWith('What\'s new, '), 'someone who was here before is told of the updates, on a card and on the sidebar\'s button');
  press('k', d, {ctrlKey: true}); await settle();
  typeTo($('#qf .qf-q'), 'what\'s new'); await settle();
  [...$$('[role=option]')].find(o => o.textContent.includes('What\'s new')).click(); await until(() => $('#news'), 'the page'); await settle();
  const dates = (await api('whatsnew')).seen, ids = $$('[data-news]').map(e => e.dataset.news);
  ok(ids.at(-1) === 'welcome' && ids[0] !== 'gantt-links' && $$('.news-new').length === ids.length - 1 && !$('#news-card'), 'Search opens the page: newest first, the unread updates marked, and no card over it');
  ok(dates.length === ids.length - 1 && !$('.news-dot'), 'opening the list reads it, on the server too');
  {const src = () => $('[data-news=grid-paste] img').getAttribute('src'), still = src(); $('[data-news-play=grid-paste]').click(); await settle();
    const got = await fetch(new URL(src(), w.location.origin));
    ok(/^pictures\/grid-paste-(light|dark)\.webp$/.test(still) && src().startsWith(still.replace('.webp', '-play.webp?')) && got.ok && got.headers.get('content-type') === 'image/webp', 'a picture that moves is a still until Play');
    $('[data-news=grid-paste] img').dispatchEvent(new w.Event('load')); await until(() => $('[data-news-play=grid-paste]').textContent === 'Play', 'the clip to end', 12000);
    ok(src().includes('-play.webp?'), 'and rests on its last picture when it ends')}
  // Every step of every tour goes to its place and finds its control there. One that doesn't has been left behind by a
  // change to the page: point the step (web/src/model/news.ts) at what replaced it, and retake its picture if that is old too.
  await api('plans/' + w.localStorage.getItem('planner.last'), {method: 'PATCH', headers: JSON_H, body: JSON.stringify({team: (await api('teams'))[0].id})});
  let keys = false; const lost = [], walked = [], news = async () => {$('#news-btn').click(); await until(() => $('#news'), 'the page'); await settle()};
  const found = () => until(() => $('#tour')?.dataset.found === 'true', 'the control').then(settle);
  for (const id of ids) {
    $(`[data-news-show=${id}]`).click();
    for (let n = 1; ; n++) {
      if (!await until(() => $('#tour')?.dataset.found === 'true', 'the control', 8000).then(() => true, () => false)) lost.push(`${id} step ${n}`);
      walked.push(id); const end = $('#tour-next').textContent === 'Done', t = $('#tour-t').textContent;
      if (t === 'Faster with the keyboard') { press('?'); await until(() => $('.ov'), 'the shortcuts'); press('Escape'); await until(() => !$('.ov'), 'the shortcuts to close'); await settle(); keys = !!$('#tour') }
      $('#tour-next').click(); await until(() => end ? !$('#tour') : $('#tour') && $('#tour-t').textContent !== t, 'the next step'); await settle();
      if (end) break;
    }
    await news();
  }
  ok(!lost.length && walked.length > ids.length, 'every step of every tour finds what it points at' + (lost.length ? ': not ' + lost.join(', ') : ''));
  ok(keys, 'the step about the keyboard is right: ? opens the shortcuts from there, and the tour is still there after');
  ok(!$('.news-new') && !$$('[data-news-show]').some(b => b.textContent !== 'Show me'), 'the marks are gone the next time, and a finished tour starts over');
  $('[data-news-show=welcome]').click(); await found(); $('#tour-next').click(); await found();
  ok(d.activeElement.id === 'tour-next' && $('#tour').getAttribute('aria-labelledby') === 'tour-t' && $('#tour [role=status]').textContent === '2 of 6', 'a step takes focus, says what it is and how many there are');
  press('Escape'); await settle();
  ok(!$('#tour') && !$('.tour-ring') && d.activeElement.id === 'add-btn', 'Esc closes the tour, with focus on the control it was at');
  await news(); $('[data-news-show=welcome]').click(); await found();
  ok($('#tour [role=status]').textContent === '2 of 6', 'and it carries on from there');
  $('#tour-next').click(); await until(() => $('#tour-t')?.textContent === 'Link two tasks', 'the next step'); await found(); press('Escape'); await settle();
  ok(d.activeElement.matches('.lr[data-id]'), 'from a box on the map, which takes no focus, it goes to the task\'s row');
  await news(); $('[data-news-show=welcome]').click(); await found();
  $('#tab-grid').click(); await until(() => !$('#tour'), 'the tour to end');
  ok($('#tab-grid').getAttribute('aria-selected') === 'true', 'going somewhere else ends it');
}, async ({$, d, typeTo, api}) => {
  const start = (await api('whatsnew')).start;
  ok(start > 0 && $('#note #note-tour') && !$('#news-card'), 'a new person\'s first visit sets their start, and the starter plan\'s note offers the tour before the card does');
  $('#note-x').click(); await settle();
  ok($('.news-t').textContent.startsWith('New here?'), 'with the note gone the card offers the tour, and none of the older updates');
  $('#tab-backlog').click(); await settle();
  $('#bk-add').focus(); await settle();
  ok($('#news-card'), 'passing through a field with Tab leaves the card where it is');
  typeTo($('#bk-add'), 'Half a'); await settle(); $('#ttl').focus(); await settle();
  ok(!$('#news-card'), 'a form half filled in keeps the card away');
  typeTo($('#bk-add'), ''); $('#bk-add').blur(); await settle(); $('#tab-map').click(); await settle();
  $('#news-later').focus(); $('#news-later').click(); await settle();
  ok(!$('#news-card') && d.activeElement !== d.body, 'Later puts the card away for the day, and focus stays on the page');
  const got = await api('whatsnew', {method: 'POST', headers: JSON_H, body: '{"start":0}'});
  ok(got.start === 0, 'an earlier start stands');
}, PAT);
