/*
 * WhatsApp button for jannat.kg and the hotel sites (bottom right corner).
 * Install: <script src="https://satuu-inbox.vercel.app/jannat-whatsapp.js" defer></script> before </body>.
 *
 * jannat.kg: the button opens a list of hotels. A hotel's own site: the button offers that hotel only.
 * `bot: true` = the AI bot answers this number. The bot knows only Jannat Resort Koy-Tash, so the other
 * hotels go to their own reception until the bot learns them. To move a hotel to the bot, change its `wa`.
 */
(function () {
  'use strict';
  if (window.__jannatWhatsApp) return;
  window.__jannatWhatsApp = true;

  var HOTELS = [
    { host: 'jannat-resort', name: 'Jannat Resort', ru: 'Кой-Таш', en: 'Koy-Tash', wa: '996707181292', bot: true },
    { host: 'jannat-regency', name: 'Jannat Regency', ru: 'Бишкек', en: 'Bishkek', wa: '996555772688' },
    { host: 'sultan-bishkek', name: 'Sultan', ru: 'Бишкек', en: 'Bishkek', wa: '996555003851' },
    { host: 'jannat-resort-osh', name: 'Jannat Resort', ru: 'Ош', en: 'Osh', tel: '996772202073' }, // its site lists no WhatsApp
    { host: 'jannat-regency-jalal-abad', name: 'Jannat Regency', ru: 'Джалал-Абад', en: 'Jalal-Abad', wa: '996772167128' },
    { host: 'sultan-jalal-abad', name: 'Sultan', ru: 'Джалал-Абад', en: 'Jalal-Abad', wa: '996772167128' },
    { host: 'sultan-kyzyl-kiya', name: 'Sultan', ru: 'Кызыл-Кия', en: 'Kyzyl-Kiya', wa: '996773080655' }
  ];

  var lang = /^en/i.test(document.documentElement.lang || '') ? 'en' : 'ru';
  var T = {
    ru: {
      open: 'Написать в WhatsApp', close: 'Закрыть', title: 'Напишите нам в WhatsApp',
      pick: 'Выберите отель, и откроется чат', one: 'Поможем с выбором номера и бронированием',
      teaser: 'Есть вопрос о номерах или ценах? Напишите нам', fast: 'Отвечаем сразу, 24/7',
      desk: 'Чат с ресепшен', call: 'Позвонить на ресепшен', start: 'Открыть чат',
      msg: function (h) { return 'Здравствуйте! Пишу с сайта jannat.kg. Интересует отель ' + h + '.'; }
    },
    en: {
      open: 'Chat on WhatsApp', close: 'Close', title: 'Message us on WhatsApp',
      pick: 'Choose a hotel to open the chat', one: 'We will help you choose a room and book',
      teaser: 'Questions about rooms or prices? Message us', fast: 'Instant replies, 24/7',
      desk: 'Chat with reception', call: 'Call reception', start: 'Open chat',
      msg: function (h) { return 'Hello! I am writing from jannat.kg. I am interested in ' + h + '.'; }
    }
  }[lang];

  var sub = location.hostname.toLowerCase().replace(/^www\./, '').split('.')[0];
  var own = HOTELS.filter(function (h) { return h.host === sub; });
  if (own.length && !own[0].wa) return; // a hotel without WhatsApp gets no WhatsApp button on its own site
  var list = own.length ? own : HOTELS;

  function label(h) { return h.name + ' ' + h[lang]; }
  function href(h) { return h.wa ? 'https://wa.me/' + h.wa + '?text=' + encodeURIComponent(T.msg(label(h))) : 'tel:+' + h.tel; }
  function note(h) { return h.bot ? T.fast : h.wa ? T.desk : T.call; }

  // Counts clicks in the analytics the site already has (Google Analytics and Yandex Metrika).
  function track(h) {
    var name = h.wa ? 'whatsapp_click' : 'phone_click';
    try { if (typeof window.gtag === 'function') window.gtag('event', name, { hotel: label(h) }); } catch (e) {}
    try {
      Object.keys(window).forEach(function (k) {
        if (/^yaCounter\d+$/.test(k) && window[k] && window[k].reachGoal) window[k].reachGoal(name, { hotel: label(h) });
      });
    } catch (e) {}
  }

  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.53.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.91-2.2-.24-.58-.49-.5-.67-.51l-.57-.01c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2.01-1.42.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.79h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88m8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.17-3.48-8.42"/></svg>';
  var CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';

  var CSS = ':host{all:initial}*{box-sizing:border-box}' +
    '.w{position:fixed;right:24px;bottom:24px;z-index:9000;font:400 15px/1.4 Raleway,Verdana,sans-serif;color:#2b2b2b}' +
    'button,a{font:inherit;color:inherit;text-decoration:none;cursor:pointer}button{border:0;background:none;padding:0}' +
    '[hidden]{display:none!important}:focus-visible{outline:3px solid #d6b36a;outline-offset:2px}' +
    '.fab{display:flex;align-items:center;justify-content:center;width:60px;height:60px;border-radius:50%;background:#1f9d55;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.28);margin-left:auto}' +
    '.fab:hover{background:#188046}.fab svg{width:32px;height:32px}' +
    '.panel{position:absolute;right:0;bottom:76px;width:340px;max-width:calc(100vw - 32px);max-height:calc(100vh - 120px);overflow:auto;background:#fff;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.3)}' +
    '.head{background:#2b2b2b;color:#fff;padding:16px 48px 16px 18px}.head b{display:block;font-weight:600;font-size:17px}.head span{font-size:14px;color:#ddd}' +
    '.x{position:absolute;top:8px;right:8px;width:40px;height:40px;color:#fff;display:flex;align-items:center;justify-content:center}.x svg{width:20px;height:20px}' +
    '.row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:52px;padding:9px 18px;border-top:1px solid #eee}.row:hover{background:#faf5ea}' +
    '.row b{display:block;font-weight:600}.row span span{display:block;font-size:13px;color:#666}.row .bot{color:#177a41}.row svg{width:22px;height:22px;flex:none;color:#1f9d55}' +
    '.go{display:block;margin:16px 18px;padding:13px;border-radius:8px;background:#1f7f49;color:#fff;text-align:center;font-weight:600}.go:hover{background:#186539}' +
    '.sub{margin:16px 18px 0}.sub b{display:block;font-weight:600}.sub span{font-size:14px;color:#666}' +
    '.tease{position:absolute;right:0;bottom:76px;width:260px;background:#fff;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.25);display:flex}' +
    '.tease .t{flex:1;text-align:left;padding:14px 0 14px 16px}.tease .c{width:40px;height:40px;color:#666;display:flex;align-items:center;justify-content:center}.tease .c svg{width:16px;height:16px}' +
    '@media(max-width:600px){.w{right:16px;bottom:16px}.fab{width:56px;height:56px}}' +
    '@media print{.w{display:none}}';

  function build() {
    var host = document.createElement('div');
    host.id = 'jannat-whatsapp';
    var root = host.attachShadow({ mode: 'open' });
    var single = list.length === 1;
    var body = single
      ? '<div class="sub"><b>' + label(list[0]) + '</b><span>' + note(list[0]) + '</span></div><a class="go" data-i="0">' + (list[0].wa ? T.start : T.call) + '</a>'
      : list.map(function (h, i) {
        return '<a class="row" data-i="' + i + '"><span><b>' + label(h) + '</b><span class="' + (h.bot ? 'bot' : '') + '">' + note(h) + '</span></span>' + (h.wa ? ICON : '') + '</a>';
      }).join('');
    root.innerHTML = '<style>' + CSS + '</style><div class="w">' +
      '<div class="panel" id="p" role="dialog" aria-label="' + T.title + '" hidden><div class="head"><b>' + T.title + '</b><span>' + (single ? T.one : T.pick) + '</span></div>' +
      '<button type="button" class="x" aria-label="' + T.close + '">' + CROSS + '</button>' + body + '</div>' +
      '<div class="tease" hidden><button type="button" class="t">' + T.teaser + '</button><button type="button" class="c" aria-label="' + T.close + '">' + CROSS + '</button></div>' +
      '<button type="button" class="fab" aria-expanded="false" aria-controls="p" aria-label="' + T.open + '">' + ICON + '</button></div>';
    document.body.appendChild(host);

    // The site's own "back to top" button sits in the same corner: lift it above ours.
    var lift = document.createElement('style');
    lift.textContent = '.scroll-up{margin-bottom:76px!important}';
    document.head.appendChild(lift);

    var $ = function (s) { return root.querySelector(s); };
    var panel = $('.panel'), tease = $('.tease'), fab = $('.fab');
    function seen() { try { sessionStorage.setItem('jwa', '1'); } catch (e) {} }
    var opened = false;
    function toggle(open) {
      opened = true; panel.hidden = !open; tease.hidden = true; seen();
      fab.setAttribute('aria-expanded', String(open));
      if (open) $('.panel a').focus(); else fab.focus();
    }
    fab.addEventListener('click', function () { toggle(panel.hidden); });
    $('.x').addEventListener('click', function () { toggle(false); });
    $('.t').addEventListener('click', function () { toggle(true); });
    $('.c').addEventListener('click', function () { tease.hidden = true; seen(); });
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) toggle(false); });
    Array.prototype.forEach.call(root.querySelectorAll('a[data-i]'), function (a) {
      var h = list[+a.getAttribute('data-i')];
      a.href = href(h);
      if (h.wa) { a.target = '_blank'; a.rel = 'noopener'; }
      a.addEventListener('click', function () { track(h); });
    });

    // The short invitation appears once per visit and never opens the list by itself.
    var shown; try { shown = sessionStorage.getItem('jwa'); } catch (e) {}
    if (!shown) setTimeout(function () { if (!opened) { tease.hidden = false; seen(); } }, 8000);
  }

  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
