/*
 * Fyzika — herní režim (vrstva navíc nad vzhledem Laboratoř).
 *
 * Načítá ho spolecne/auth.js na každé stránce s přihlášením; HTML stránek se kvůli němu nemění.
 * Herní režim je jen pro přihlášené. Tlačítko „Herní režim“ je vedle přepínače vzhledu;
 * nepřihlášeného pošle na přihlášení a po přihlášení se režim zapne sám.
 *
 * Co režim přidává:
 * - lištu s Atomíkem, úrovní, XP, sérií dní a hvězdičkami,
 * - na hlavním rozcestníku uvítání s tlačítky „Pokračovat“ a „Denní výzva“,
 * - hvězdičky (0–3) u témat na rozcestnících ročníků a souhrn u ročníků na hlavním rozcestníku,
 * - upozornění „+XP“ a „Nová úroveň“ při novém rekordu v tréninku nebo hře na čas,
 * - kvíz se životy na všech stránkách se záložkou Kvíz (viz „kvíz se životy“ níže).
 *
 * Odkud se berou body:
 * - XP a hvězdičky za tréninky a hry se počítají z nejlepších výsledků (FyzikaScores.map).
 *   Ty se přes účet synchronizují, takže je žák vidí na každém zařízení. Body nejde „vyfarmit“
 *   opakováním snadné úlohy: počítá se jen nejlepší výsledek a každá disciplína má strop.
 * - Navštívená témata a dny s tréninkem (série dní) jsou zatím jen v tomto prohlížeči,
 *   protože server ukládá jen nejlepší výsledky disciplín.
 *
 * Pravidla (snadno upravitelná v PRAVIDLA níže):
 * - trénink (série): 10 XP za každou správnou odpověď nejlepší série, nejvýš 50 → 500 XP,
 * - hra na čas: 1 XP za bod nejlepšího výsledku, nejvýš 300 bodů → 300 XP
 *   (hry dávají obvykle 10 bodů za správnou odpověď, u těžších úloh víc),
 * - první návštěva tématu: 20 XP, každý den s tréninkem: 30 XP,
 * - hvězdičky u tématu s tréninkem: ★ téma otevřeno nebo jakýkoli výsledek,
 *   ★★ série aspoň 5 (nebo hra aspoň 50 bodů), ★★★ série aspoň 10 (nebo hra aspoň 100 bodů);
 *   téma bez tréninku má jedinou hvězdičku za otevření,
 * - kvíz se životy: kolo má 10 otázek a 3 životy; špatná odpověď i „Nevím“ stojí život.
 *   Dokončené kolo dá 20 XP + 10 XP za každý zbývající život (bez chyby 50 XP);
 *   za kvíz jednoho tématu lze získat nejvýš 100 XP denně. Tyto XP jsou zatím jen v tomto prohlížeči.
 *
 * Odznaky (achievementy): seznam ODZNAKY níže, přehled se otevírá tlačítkem 🏅 v liště.
 * Tajné odznaky se v přehledu ukážou až po získání. Odznaky XP nepřidávají.
 */
(function () {
  'use strict';
  if (window.FyzikaHra) return;

  var PRAVIDLA = {
    xpSerie: 10, maxSerie: 50,
    xpHra: 1, maxHra: 300,
    xpNavsteva: 20, xpDen: 30,
    hvezda2Serie: 5, hvezda3Serie: 10,
    hvezda2Hra: 50, hvezda3Hra: 100,
    // kvíz se životy
    srdicek: 3, otazekVKole: 10,
    xpKolo: 20, xpSrdicko: 10, xpKvizDenStrop: 100
  };
  var SLOZKY_TEMAT = { kvinta: 1, sexta: 1, septima: 1, oktava: 1, mereni: 1 };
  var ROZCESTNIKY = { 'kvinta.html': 'kvinta', 'sexta.html': 'sexta', 'septima.html': 'septima', 'oktava.html': 'oktava', 'mereni.html': 'mereni' };
  var K_CEKA = 'fyzika-hra-po-prihlaseni';

  var SITE_ROOT = (function () {
    var src = document.currentScript && document.currentScript.src;
    return src ? src.replace(/spolecne\/hra\.js(?:[?#].*)?$/, '') : '';
  })();

  // ---------- pomocné ----------

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function lsJson(k) { try { var r = lsGet(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function cislo(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function dnes(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function den(n) { return n === 1 ? 'den' : n >= 2 && n <= 4 ? 'dny' : 'dní'; }
  function hvezdicek(n) { return n === 1 ? 'hvězdička' : n >= 2 && n <= 4 ? 'hvězdičky' : 'hvězdiček'; }

  function auth() { return window.FyzikaAuth || null; }
  function uzivatel() { var a = auth(); return a ? a.getUser() : null; }
  function mapa() { return (window.FyzikaScores && window.FyzikaScores.map) || {}; }
  function slozky() { var a = auth(); return (a && a.pageDir) || {}; }
  function strankaTady() {
    var a = auth();
    if (a) return a.currentPage();
    return (location.pathname.split('/').pop() || 'index.html');
  }
  function slozkaTady() {
    var parts = location.pathname.split('/');
    return parts.length > 1 ? parts[parts.length - 2] : '';
  }
  function jeTema(page) {
    var d = slozky()[page];
    return !!(d && SLOZKY_TEMAT[d]);
  }
  function url(page) { var a = auth(); return a ? a.pageUrl(page) : page; }

  // Stránka skrytá vyučujícím (konfigurace viditelnosti) se do výzev ani souhrnů nepočítá.
  function skryta(page) {
    var a = auth();
    var cfg = a && a.cachedPageConfig ? a.cachedPageConfig() : null;
    if (!cfg) return false;
    for (var i = 0; i < cfg.pages.length; i++) if (cfg.pages[i].file === page) return !cfg.pages[i].visible;
    return false;
  }

  // ---------- stav (per účet, v tomto prohlížeči) ----------

  function klic(u) { return 'fyzika-hra:' + u.id; }
  function stav() {
    var u = uzivatel();
    if (!u) return null;
    var s = lsJson(klic(u));
    if (!s || typeof s !== 'object') s = {};
    if (!s.navstevy || typeof s.navstevy !== 'object') s.navstevy = {};
    if (!s.dny || typeof s.dny !== 'object') s.dny = {};
    return s;
  }
  function ulozStav(s) { var u = uzivatel(); if (u && s) lsSet(klic(u), JSON.stringify(s)); }
  function zapnuto() { var s = stav(); return !!(s && s.zap); }

  // ---------- výpočet XP a hvězdiček ----------

  function nejlepsi(e) {
    var o = lsJson(e.key);
    if (!o || typeof o !== 'object') return 0;
    var v = o[e.field];
    return typeof v === 'number' && isFinite(v) && v > 0 ? Math.trunc(v) : 0;
  }

  function tema(page, s) {
    var entries = mapa()[page] || [];
    var serie = 0, hra = 0, xp = 0;
    entries.forEach(function (e) {
      var v = nejlepsi(e);
      if (/^hra/.test(e.d)) { hra = Math.max(hra, v); xp += PRAVIDLA.xpHra * Math.min(v, PRAVIDLA.maxHra); }
      else { serie = Math.max(serie, v); xp += PRAVIDLA.xpSerie * Math.min(v, PRAVIDLA.maxSerie); }
    });
    var navstiveno = !!(s && s.navstevy[page]);
    var max = entries.length ? 3 : 1;
    var hv = 0;
    if (navstiveno || serie > 0 || hra > 0) hv = 1;
    if (max === 3) {
      if (serie >= PRAVIDLA.hvezda2Serie || hra >= PRAVIDLA.hvezda2Hra) hv = 2;
      if (serie >= PRAVIDLA.hvezda3Serie || hra >= PRAVIDLA.hvezda3Hra) hv = 3;
    }
    var dalsi = '';
    if (hv < max) {
      if (hv === 0) dalsi = 'otevři téma';
      else if (hv === 1) dalsi = 'série ' + PRAVIDLA.hvezda2Serie + ' v tréninku';
      else dalsi = 'série ' + PRAVIDLA.hvezda3Serie + ' v tréninku';
    }
    return { page: page, hv: hv, max: max, xp: xp, serie: serie, hra: hra, trenink: entries.length > 0, dalsi: dalsi };
  }

  function vsechnaTemata() {
    var d = slozky(), out = [];
    for (var p in d) if (d.hasOwnProperty(p) && SLOZKY_TEMAT[d[p]]) out.push(p);
    return out;
  }

  function soucty(s) {
    var xp = 0, hv = 0, hvMax = 0;
    vsechnaTemata().forEach(function (p) {
      var t = tema(p, s);
      xp += t.xp;
      if (!skryta(p)) { hv += t.hv; hvMax += t.max; }
    });
    var navstev = 0;
    for (var p in s.navstevy) if (s.navstevy.hasOwnProperty(p)) navstev++;
    var dnu = 0;
    for (var d in s.dny) if (s.dny.hasOwnProperty(d)) dnu++;
    xp += navstev * PRAVIDLA.xpNavsteva + dnu * PRAVIDLA.xpDen;
    xp += typeof s.kvizXp === 'number' && s.kvizXp > 0 ? s.kvizXp : 0;
    return { xp: xp, hv: hv, hvMax: hvMax, serieDnu: serieDnu(s) };
  }

  // Úroveň n → n+1 stojí 100 + 50·(n−1) XP (100, 150, 200, …).
  function uroven(xp) {
    var n = 1, od = 0, potreba = 100;
    while (xp >= od + potreba) { od += potreba; n++; potreba = 100 + 50 * (n - 1); }
    return { n: n, od: od, potreba: potreba, v: xp - od };
  }

  // Počet dní po sobě s tréninkem, končící dneškem (nebo včerejškem, když dnes ještě nebyl).
  function serieDnu(s) {
    var d = new Date(), n = 0;
    if (!s.dny[dnes(d)]) d.setDate(d.getDate() - 1);
    while (s.dny[dnes(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ---------- Atomík ----------

  function atomik(velikost, nalada) {
    var oci = nalada === 'radost'
      ? '<path d="M41 47q4-5 8 0M51 47q4-5 8 0" fill="none" stroke="#1b2533" stroke-width="2.6" stroke-linecap="round"/>'
      : '<ellipse cx="45" cy="47" rx="3.4" ry="4.4" fill="#1b2533"/><ellipse cx="55" cy="47" rx="3.4" ry="4.4" fill="#1b2533"/>' +
        '<circle cx="46.2" cy="45.4" r="1.3" fill="#fff"/><circle cx="56.2" cy="45.4" r="1.3" fill="#fff"/>';
    return '<svg class="hra-atomik" width="' + velikost + '" height="' + velikost + '" viewBox="0 0 100 100" aria-hidden="true">' +
      '<defs><radialGradient id="hraJadro" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#ffe9a0"/>' +
      '<stop offset=".5" stop-color="#f4b63a"/><stop offset="1" stop-color="#d9821c"/></radialGradient></defs>' +
      '<g fill="none" stroke-width="3.2">' +
      '<ellipse cx="50" cy="50" rx="46" ry="17" stroke="var(--hra-orbit-1)" transform="rotate(60 50 50)"/>' +
      '<ellipse cx="50" cy="50" rx="46" ry="17" stroke="var(--hra-orbit-2)" transform="rotate(-60 50 50)"/>' +
      '<ellipse cx="50" cy="50" rx="46" ry="17" stroke="var(--hra-orbit-3)"/></g>' +
      '<circle cx="50" cy="50" r="17" fill="url(#hraJadro)" stroke="#1b2533" stroke-width="1.4"/>' + oci +
      '<path d="M45 55q5 4.5 10 0" fill="none" stroke="#1b2533" stroke-width="2.2" stroke-linecap="round"/>' +
      '<circle cx="9" cy="35" r="3.4" fill="var(--hra-orbit-1)"/><circle cx="83" cy="80" r="3.4" fill="var(--hra-orbit-2)"/>' +
      '</svg>';
  }

  function hvezdy(n, max) {
    var s = '';
    for (var i = 0; i < max; i++) s += i < n ? '★' : '☆';
    return s;
  }

  // ---------- CSS ----------

  function pridejCss() {
    if (!SITE_ROOT || document.getElementById('hra-css')) return;
    var l = document.createElement('link');
    l.id = 'hra-css';
    l.rel = 'stylesheet';
    l.href = SITE_ROOT + 'spolecne/hra.css';
    (document.head || document.documentElement).appendChild(l);
  }

  // ---------- tlačítko ----------

  var tlacitko = null;

  function vykresliTlacitko() {
    if (!document.body || document.body.hasAttribute('data-fz-nobar')) return;
    var wrap = document.querySelector('.wrap');
    if (!wrap) return;
    if (!tlacitko) {
      tlacitko = el('button', 'vzhled-btn hra-btn');
      tlacitko.type = 'button';
      tlacitko.addEventListener('click', prepni);
    }
    var vz = wrap.querySelector(':scope > .vzhled-btn:not(.hra-btn)');
    if (vz) wrap.insertBefore(tlacitko, vz.nextSibling);
    else if (tlacitko.parentNode !== wrap) wrap.insertBefore(tlacitko, wrap.firstChild);
    var u = uzivatel(), zap = zapnuto();
    tlacitko.innerHTML = atomik(16) + '<span>Herní režim' + (zap ? ': zapnutý' : '') + '</span>';
    tlacitko.classList.toggle('on', zap);
    tlacitko.setAttribute('aria-pressed', zap ? 'true' : 'false');
    tlacitko.title = !u ? 'Herní režim: XP, úrovně a hvězdičky. Vyžaduje přihlášení.'
      : zap ? 'Vypnout herní režim' : 'Zapnout herní režim: XP, úrovně a hvězdičky';
  }

  function prepni() {
    var u = uzivatel();
    if (!u) {
      lsSet(K_CEKA, '1');
      var here = strankaTady();
      var a = auth();
      location.href = url('prihlaseni.html') + (a && a.isLocalPage(here) ? '?dalsi=' + encodeURIComponent(here) : '');
      return;
    }
    var s = stav();
    s.zap = !s.zap;
    if (s.zap) s.xpVidene = soucty(s).xp;
    ulozStav(s);
    var nove = s.zap ? zkontrolujOdznaky(s) : [];
    vykresli();
    if (s.zap) uvitani(nove.length);
  }

  // ---------- záznam aktivity ----------

  function zaznamenejNavstevu() {
    var s = stav();
    if (!s) return;
    var page = strankaTady();
    if (!jeTema(page)) return;
    var titul = (document.title || '').replace(/\s+[—–-]\s+Fyzika\s*$/, '').trim();
    if (!s.navstevy[page]) s.navstevy[page] = { t: titul, d: dnes() };
    else s.navstevy[page].t = titul || s.navstevy[page].t;
    s.posledni = page;
    zaznamenejDnesTema(s, page);
    ulozStav(s);
  }

  function zaznamenejTrenink(discipline, score, attempt) {
    var s = stav();
    if (!s) return;
    var d = dnes();
    zaznamenejZnaky(s);
    var c = cit(s);
    if (discipline && !attempt) {
      c.rekordy = (c.rekordy || 0) + 1;
      if (/^hra/.test(discipline)) c.rekordyHra = (c.rekordyHra || 0) + 1;
    }
    if (attempt) c.hry = (c.hry || 0) + 1;
    s.dny[d] = (s.dny[d] || 0) + 1;
    // starší záznamy dní (víc než rok) se mažou, ať stav neroste donekonečna
    var hranice = new Date(); hranice.setDate(hranice.getDate() - 400);
    var h = dnes(hranice);
    for (var k in s.dny) if (s.dny.hasOwnProperty(k) && k < h) delete s.dny[k];
    ulozStav(s);
  }

  // Aplety volají FyzikaScores.report(…) při novém rekordu a na konci hry na čas.
  function napojReport() {
    var fs = window.FyzikaScores;
    if (!fs || fs._hra) return;
    var puvodni = fs.report;
    fs.report = function (discipline, score, attempt) {
      var r = puvodni.apply(this, arguments);
      try {
        if (uzivatel()) {
          zaznamenejTrenink(String(discipline || ''), Number(score) || 0, attempt === true);
          setTimeout(zkontrolujZisk, 60);
        }
      } catch (e) {}
      return r;
    };
    fs._hra = true;
  }

  // Porovná XP s naposledy ukázaným stavem a případně ukáže „+XP“ / „Nová úroveň“.
  function zkontrolujZisk(potichu) {
    var s = stav();
    if (!s) return;
    var t = soucty(s);
    var pred = typeof s.xpVidene === 'number' ? s.xpVidene : t.xp;
    s.xpVidene = t.xp;
    ulozStav(s);
    var nove = zkontrolujOdznaky(s);
    if (!s.zap) return;
    vykresli();
    if (!potichu && t.xp > pred) {
      var u1 = uroven(pred).n, u2 = uroven(t.xp).n;
      if (u2 > u1) oznameni('Nová úroveň ' + u2 + '!', '+' + cislo(t.xp - pred) + ' XP. Jen tak dál.', 'radost');
      else oznameni('+' + cislo(t.xp - pred) + ' XP', 'Body se připsaly.', null);
    }
    // Nové odznaky se oznamují vždy (i po synchronizaci nebo návštěvě tématu).
    if (nove.length) oznamOdznaky(nove);
  }

  // ---------- oznámení ----------

  var oznBox = null, oznTimer = null, oznFronta = [], oznBezi = false;
  function oznameni(nadpis, text, nalada, ikona) {
    oznFronta.push([nadpis, text, nalada, ikona]);
    if (!oznBezi) dalsiOznameni();
  }
  function dalsiOznameni() {
    var o = oznFronta.shift();
    if (!o) { oznBezi = false; return; }
    oznBezi = true;
    ukazOznameni(o[0], o[1], o[2], o[3]);
    oznTimer = setTimeout(function () {
      if (oznBox) oznBox.classList.remove('vidi');
      setTimeout(dalsiOznameni, 300);
    }, 3800);
  }
  function ukazOznameni(nadpis, text, nalada, ikona) {
    if (!document.body) return;
    if (!oznBox) {
      oznBox = el('div', 'hra-ozn');
      oznBox.setAttribute('role', 'status');
      oznBox.setAttribute('aria-live', 'polite');
      document.body.appendChild(oznBox);
    }
    oznBox.innerHTML = '';
    var ik = el('span', 'hra-ozn-ik');
    if (ikona) { ik.classList.add('odznak'); ik.textContent = ikona; } else ik.innerHTML = atomik(44, nalada);
    var tx = el('span', 'hra-ozn-tx');
    tx.appendChild(el('b', null, nadpis));
    if (text) tx.appendChild(el('span', null, text));
    oznBox.appendChild(ik); oznBox.appendChild(tx);
    oznBox.classList.remove('vidi'); void oznBox.offsetWidth; oznBox.classList.add('vidi');
  }

  function uvitani(noveOdznaky) {
    var s = stav(); if (!s) return;
    var t = soucty(s), lv = uroven(t.xp);
    oznameni('Herní režim je zapnutý', 'Úroveň ' + lv.n + ', ' + cislo(t.xp) + ' XP. Body se počítají i z dřívějších rekordů.', 'radost');
    if (noveOdznaky) oznameni('Odznaky: ' + noveOdznaky, 'Za to, co už máš za sebou. Přehled najdeš v liště nahoře (🏅).', 'radost');
  }


  // ---------- kvíz se životy ----------
  //
  // Všechny kvízy webu mají stejnou stavbu (#kviz-section, #kviz-q, #kviz-feedback s třídou ok/bad,
  // #kviz-btn-check, #kviz-btn-skip). Vyhodnocení otázky se pozná podle toho, že se zobrazí
  // #kviz-feedback; při další otázce se zase skryje. Stránky se proto nemusí měnit.

  var kv = null; // stav kola na této stránce: { srdicka, odpovedi, spravne, konec: null|'prohra'|'vyhra', vyhodnoceno }

  var RADY_PROHRA = [
    'Nevadí! Přečti si vysvětlení u otázek s chybou a zkus to znovu.',
    'Chybami se člověk učí. Než začneš nové kolo, mrkni do teorie.',
    'Zkus u každé otázky nejdřív vyloučit odpovědi, které určitě nesedí.',
    'Nespěchej. Přečti si otázku dvakrát, než odpovíš.'
  ];

  function kvizPrvky() {
    var sec = document.getElementById('kviz-section');
    var q = document.getElementById('kviz-q');
    var fb = document.getElementById('kviz-feedback');
    if (!sec || !q || !fb) return null;
    return { sec: sec, q: q, fb: fb, check: document.getElementById('kviz-btn-check'), skip: document.getElementById('kviz-btn-skip') };
  }

  function noveKolo() {
    kv = { srdicka: PRAVIDLA.srdicek, odpovedi: 0, spravne: 0, konec: null, vyhodnoceno: false };
  }

  function kvizVykresli() {
    var p = kvizPrvky();
    var stare = document.querySelectorAll('.hra-srdicka, .hra-kolo-konec');
    for (var i = 0; i < stare.length; i++) stare[i].parentNode.removeChild(stare[i]);
    if (!p) return;
    if (p.sec) p.sec.classList.remove('hra-kviz-konec');
    if (!zapnuto()) return;
    if (!kv) noveKolo();

    var bar = el('div', 'hra-srdicka');
    bar.appendChild(el('span', 'hra-zivoty-txt', 'Životy'));
    var sr = el('span', 'hra-srdce');
    sr.setAttribute('aria-label', 'Životy: ' + kv.srdicka + ' z ' + PRAVIDLA.srdicek);
    for (var j = 0; j < PRAVIDLA.srdicek; j++) {
      var h = el('span', j < kv.srdicka ? 'plne' : 'prazdne', j < kv.srdicka ? '❤' : '♡');
      h.setAttribute('aria-hidden', 'true');
      sr.appendChild(h);
    }
    bar.appendChild(sr);
    var otazka = Math.min(kv.odpovedi + (kv.vyhodnoceno || kv.konec ? 0 : 1), PRAVIDLA.otazekVKole);
    bar.appendChild(el('span', 'hra-kolo-txt', 'otázka ' + otazka + ' z ' + PRAVIDLA.otazekVKole + ' · správně ' + kv.spravne));
    var postup = el('span', 'hra-kolo-bar'); var pi = el('i');
    pi.style.width = Math.round(100 * kv.odpovedi / PRAVIDLA.otazekVKole) + '%';
    postup.appendChild(pi); bar.appendChild(postup);
    p.q.parentNode.insertBefore(bar, p.q);

    if (kv.konec) {
      p.sec.classList.add('hra-kviz-konec');
      var box = el('div', 'hra-kolo-konec ' + kv.konec);
      box.setAttribute('role', 'status');
      var ik = el('span', 'hra-ozn-ik'); ik.innerHTML = atomik(64, kv.konec === 'vyhra' ? 'radost' : null);
      box.appendChild(ik);
      var tx = el('div', 'hra-kolo-tx');
      if (kv.konec === 'vyhra') {
        tx.appendChild(el('b', null, kv.srdicka === PRAVIDLA.srdicek ? 'Kolo bez chyby!' : 'Kolo dokončeno!'));
        tx.appendChild(el('p', null, 'Správně ' + kv.spravne + ' z ' + PRAVIDLA.otazekVKole + ', zbývající životy: ' + kv.srdicka + '. ' +
          (kv.xp > 0 ? 'Získáváš +' + kv.xp + ' XP.' : 'Dnešní strop XP za kvíz tohoto tématu je vyčerpaný, ale procvičovat můžeš dál.')));
      } else {
        tx.appendChild(el('b', null, 'Došly životy'));
        tx.appendChild(el('p', null, 'Správně ' + kv.spravne + ' z ' + kv.odpovedi + '. Atomík radí: ' + kv.rada));
      }
      var b = el('button', 'hra-tl', kv.konec === 'vyhra' ? 'Další kolo →' : 'Zkusit znovu →');
      b.type = 'button';
      b.addEventListener('click', function () {
        noveKolo();
        kvizVykresli();
        // na další otázku přejde stránka sama (tlačítko teď ukazuje „Další otázka →“ nebo „Zamíchat…“)
        if (p.check) p.check.click();
        else { var r = document.getElementById('kviz-btn-restart'); if (r) r.click(); }
      });
      tx.appendChild(b);
      box.appendChild(tx);
      p.fb.parentNode.insertBefore(box, p.fb.nextSibling);
      if (kv.zamer) { kv.zamer = false; setTimeout(function () { b.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 30); }
    }
  }

  function kvizVyhodnoceno(ok) {
    if (!kv || kv.konec) return;
    kv.odpovedi++;
    if (ok) kv.spravne++; else kv.srdicka--;
    var st = stav();
    if (st) { zaznamenejZnaky(st); ulozStav(st); }
    if (kv.srdicka <= 0) {
      kv.srdicka = 0; kv.konec = 'prohra'; kv.zamer = true;
      kvizPocitadla(false, 0);
      kv.rada = RADY_PROHRA[Math.floor(Math.random() * RADY_PROHRA.length)];
    } else if (kv.odpovedi >= PRAVIDLA.otazekVKole) {
      kv.konec = 'vyhra'; kv.zamer = true;
      kvizPocitadla(true, kv.srdicka);
      kv.xp = odmenaZaKolo(kv.srdicka);
    }
    kvizVykresli();
    if (kv.konec) setTimeout(zkontrolujZisk, 60);
  }

  // Připíše XP za dokončené kolo (se stropem na téma a den) a vrátí, kolik se opravdu připsalo.
  function odmenaZaKolo(srdicka) {
    var s = stav();
    if (!s) return 0;
    var page = strankaTady(), d = dnes();
    if (!s.kvizDen || s.kvizDen.d !== d) s.kvizDen = { d: d, xp: {} };
    var uz = s.kvizDen.xp[page] || 0;
    var xp = Math.max(0, Math.min(PRAVIDLA.xpKolo + PRAVIDLA.xpSrdicko * srdicka, PRAVIDLA.xpKvizDenStrop - uz));
    s.kvizDen.xp[page] = uz + xp;
    s.kvizXp = (s.kvizXp || 0) + xp;
    if (!s.kvizNej || typeof s.kvizNej !== 'object') s.kvizNej = {};
    s.kvizNej[page] = Math.max(s.kvizNej[page] || 0, srdicka);
    s.dny[d] = (s.dny[d] || 0) + 1;
    ulozStav(s);
    return xp;
  }

  function napojKviz() {
    var p = kvizPrvky();
    if (!p || p.fb._hra) return;
    p.fb._hra = true;
    new MutationObserver(function () {
      if (!zapnuto() || !kv) return;
      if (p.fb.hidden) {
        if (kv.vyhodnoceno) { kv.vyhodnoceno = false; kvizVykresli(); }
        return;
      }
      if (kv.vyhodnoceno || kv.konec) return;
      var ok = p.fb.classList.contains('ok'), bad = p.fb.classList.contains('bad');
      if (!ok && !bad) return;
      kv.vyhodnoceno = true;
      kvizVyhodnoceno(ok);
    }).observe(p.fb, { attributes: true, attributeFilter: ['hidden', 'class'] });

    // Po konci kola se další otázka otevře jen tlačítkem „Další kolo“ / „Zkusit znovu“.
    function blokuj(ev) {
      if (!zapnuto() || !kv || !kv.konec || p.sec.hidden) return false;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      var box = document.querySelector('.hra-kolo-konec');
      if (box) { box.classList.remove('zatres'); void box.offsetWidth; box.classList.add('zatres'); var b = box.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
      return true;
    }
    document.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('#kviz-btn-check, #kviz-btn-skip, #kviz-btn-restart, #kviz-opt-grid button, #kviz-type-row button') : null;
      if (t && t.closest('#kviz-section')) blokuj(ev);
    }, true);
    document.addEventListener('keydown', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('.hra-kolo-konec')) return;
      if (/^(Enter|[a-dA-D1-4])$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        var tag = ev.target && ev.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        blokuj(ev);
      }
    }, true);
  }

  // ---------- odznaky (achievementy) ----------
  //
  // Každý odznak má podmínku nad „kontextem“ (XP, hvězdičky, rekordy, dny, kvízová kola…).
  // Získané odznaky se ukládají se dnem získání do stavu účtu (s.odznaky) a už se neodebírají,
  // ani když se později změní data (např. vyučující skryje téma).
  // Tajné odznaky (tajny: true) se v přehledu neukazují, dokud je žák nezíská.

  // Kapitoly podle rozcestníků ročníků (pro odznaky „všechny hvězdičky v kapitole“).
  var KAPITOLY = {
    uvod: ['prevody-jednotek', 'skladani-vektoru', 'kalkulacka-fx82cex'],
    kinematika: ['prumerna-okamzita-rychlost', 'grafy-rovnomerneho-pohybu', 'grafy-rovnomerne-zrychleneho-pohybu', 'pohyb-po-kruznici'],
    dynamika: ['sila', 'prvni-newtonuv-zakon', 'druhy-newtonuv-zakon', 'treti-newtonuv-zakon', 'hybnost', 'treci-sila', 'dostrediva-sila', 'neinercialni-soustavy'],
    newton: ['prvni-newtonuv-zakon', 'druhy-newtonuv-zakon', 'treti-newtonuv-zakon'],
    navody: ['zaokrouhlovani-vysledku', 'zpracovani-mereni', 'neprime-mereni'],
    laborky: ['krabicka-multivitaminu', 'plastove-disky', 'va-charakteristika-diod'],
    opticke: ['kulova-zrcadla', 'cocky', 'zorny-uhel-a-lupa', 'mikroskop', 'dalekohled'],
    optik: ['kulova-zrcadla', 'cocky', 'zorny-uhel-a-lupa'],
    pristroje: ['mikroskop', 'dalekohled'],
    vlnova: ['difrakce-svetla', 'interference-svetla', 'polarizace-svetla'],
    zareni: ['spektrum-em-zareni', 'druhy-zareni', 'spektra-latek', 'zareni-cerneho-telesa', 'zarovka-v-praxi'],
    atomova: ['rozmery-v-mikrosvete', 'vazebna-energie', 'modely-atomu', 'spektrum-vodiku', 'bohruv-model', 'fotoelektricky-jev',
      'vlnove-vlastnosti-castic', 'kvantova-mechanika', 'kvantova-cisla', 'laser', 'castice-a-interakce'],
    kvantovy: ['bohruv-model', 'fotoelektricky-jev', 'kvantova-cisla'],
    atom: ['modely-atomu', 'spektrum-vodiku', 'bohruv-model'],
    teplo: ['prvni-termodynamicky-zakon'],
    magnet: ['castice-v-magnetickem-poli']
  };

  function cit(s) {
    if (!s.cit || typeof s.cit !== 'object') s.cit = {};
    if (!s.cit.znaky || typeof s.cit.znaky !== 'object') s.cit.znaky = {};
    return s.cit;
  }

  // Okolnosti aktivity (čas, datum, vzhled) pro tajné odznaky. Volá se při tréninku i v kvízu.
  function zaznamenejZnaky(s) {
    var c = cit(s), z = c.znaky, d = new Date(), h = d.getHours();
    var md = (d.getMonth() + 1) + '-' + d.getDate();
    if (h >= 22) z.sova = 1;
    if (h < 4) z.pulnoc = 1;
    if (h >= 5 && h < 7) z.ptace = 1;
    if (h === 12 && d.getMinutes() < 15) z.poledne = 1;
    if (md === '3-14') z.pi = 1;
    if (md === '12-31' || md === '1-1') z.silvestr = 1;
    if (md === '12-24') z.vanoce = 1;
    if (d.getDay() === 5 && d.getDate() === 13) z.patek13 = 1;
    if (document.documentElement.getAttribute('data-vzhled') === 'tmavy') z.tma = 1;
    else z.svetlo = 1;
    if (window.innerWidth && window.innerWidth < 600) z.mobil = 1;
    else z.pocitac = 1;
    // návrat po pauze aspoň 14 dní
    var dnesni = dnes(d), posledni = null;
    for (var k in s.dny) if (s.dny.hasOwnProperty(k) && k < dnesni && (!posledni || k > posledni)) posledni = k;
    if (posledni && !s.dny[dnesni] && rozdilDni(posledni, dnesni) >= 14) z.navrat = 1;
  }

  // Témata otevřená dnes (pro odznak „Zvědavec“).
  function zaznamenejDnesTema(s, page) {
    var c = cit(s), d = dnes();
    if (!c.dnesTemata || c.dnesTemata.d !== d) c.dnesTemata = { d: d, p: {} };
    c.dnesTemata.p[page] = 1;
  }

  function rozdilDni(a, b) {
    var pa = a.split('-'), pb = b.split('-');
    var da = Date.UTC(+pa[0], +pa[1] - 1, +pa[2]), db = Date.UTC(+pb[0], +pb[1] - 1, +pb[2]);
    return Math.round((db - da) / 86400000);
  }

  function kvizPocitadla(vyhra, srdicka) {
    var s = stav();
    if (!s) return;
    var c = cit(s), page = strankaTady();
    if (!c.kvizTemata || typeof c.kvizTemata !== 'object') c.kvizTemata = {};
    if (!c.bezChybyTemata || typeof c.bezChybyTemata !== 'object') c.bezChybyTemata = {};
    if (vyhra) {
      c.kola = (c.kola || 0) + 1;
      c.kvizTemata[page] = 1;
      if (srdicka === PRAVIDLA.srdicek) { c.bezChyby = (c.bezChyby || 0) + 1; c.bezChybyTemata[page] = 1; c.bezChybyVRade = (c.bezChybyVRade || 0) + 1; }
      else c.bezChybyVRade = 0;
      c.maxBezChybyVRade = Math.max(c.maxBezChybyVRade || 0, c.bezChybyVRade || 0);
      if (srdicka === 1) c.posledniZivot = (c.posledniZivot || 0) + 1;
      if (c.posledniProhra === page) c.poProhre = 1;
      if ((c.prohryVRade || 0) >= 3) c.fenix = 1;
      c.prohryVRade = 0;
      c.posledniProhra = null;
      c.dnesKola = c.dnesKola && c.dnesKola.d === dnes() ? c.dnesKola : { d: dnes(), n: 0 };
      c.dnesKola.n++;
      c.maxKolDen = Math.max(c.maxKolDen || 0, c.dnesKola.n);
    } else {
      c.prohry = (c.prohry || 0) + 1;
      c.prohryVRade = (c.prohryVRade || 0) + 1;
      c.posledniProhra = page;
      c.bezChybyVRade = 0;
    }
    ulozStav(s);
  }

  function pocetKlicu(o) { var n = 0; if (o) for (var k in o) if (o.hasOwnProperty(k)) n++; return n; }

  // Všechno, z čeho se odznaky počítají, spočítané jednou.
  function kontext(s) {
    var c = { s: s, cit: cit(s) };
    var tot = soucty(s);
    c.xp = tot.xp; c.hvezdy = tot.hv; c.hvezdyMax = tot.hvMax;
    c.uroven = uroven(tot.xp).n;
    c.serieDnu = tot.serieDnu;
    c.t = {};
    c.maxSerie = 0; c.serie5 = 0; c.serie10 = 0; c.serie20 = 0; c.tri = 0; c.hraTemat = 0;
    vsechnaTemata().forEach(function (p) {
      var t = tema(p, s);
      c.t[p.replace(/\.html$/, '')] = t;
      c.maxSerie = Math.max(c.maxSerie, t.serie);
      if (t.serie >= 5) c.serie5++;
      if (t.serie >= 10) c.serie10++;
      if (t.serie >= 20) c.serie20++;
      if (t.max === 3 && t.hv === 3) c.tri++;
      if (t.hra > 0) c.hraTemat++;
    });
    // hry na čas podle délky (disciplíny hra-60s, hra-u2-120s…)
    c.hra = { 60: 0, 120: 0, 180: 0, 300: 0 };
    var m = mapa();
    for (var p in m) if (m.hasOwnProperty(p)) m[p].forEach(function (e) {
      var r = /^hra.*-(\d+)s$/.exec(e.d);
      if (r && c.hra[r[1]] !== undefined) c.hra[r[1]] = Math.max(c.hra[r[1]], nejlepsi(e));
    });
    c.hraUrovne = 0;
    (m['prvni-termodynamicky-zakon.html'] || []).forEach(function (e) { if (/^hra-u3/.test(e.d)) c.hraUrovne = Math.max(c.hraUrovne, nejlepsi(e)); });
    c.navstev = pocetKlicu(s.navstevy);
    var dny = Object.keys(s.dny).sort();
    c.dnu = dny.length;
    c.maxZaDen = 0; c.nejSerieDnu = 0; c.vikend = false;
    var run = 0, pred = null;
    dny.forEach(function (d) {
      c.maxZaDen = Math.max(c.maxZaDen, s.dny[d]);
      run = pred && rozdilDni(pred, d) === 1 ? run + 1 : 1;
      c.nejSerieDnu = Math.max(c.nejSerieDnu, run);
      pred = d;
      var pa = d.split('-'), dt = new Date(+pa[0], +pa[1] - 1, +pa[2]);
      if (dt.getDay() === 6) { dt.setDate(dt.getDate() + 1); if (s.dny[dnes(dt)]) c.vikend = true; }
    });
    c.dnesTemat = c.cit.dnesTemata && c.cit.dnesTemata.d === dnes() ? pocetKlicu(c.cit.dnesTemata.p) : 0;
    c.maxDnesTemat = Math.max(c.cit.maxDnesTemat || 0, c.dnesTemat);
    c.cit.maxDnesTemat = c.maxDnesTemat;
    c.kvizTemat = pocetKlicu(c.cit.kvizTemata);
    c.bezChybyTemat = pocetKlicu(c.cit.bezChybyTemata);
    c.odznaku = pocetKlicu(s.odznaky);
    return c;
  }

  // Jsou v kapitole (seznamu témat) všechny viditelné stránky na plný počet hvězdiček?
  function kapitolaHotova(c, klic) {
    var list = KAPITOLY[klic] || [], aspon = false;
    for (var i = 0; i < list.length; i++) {
      if (skryta(list[i] + '.html')) continue;
      var t = c.t[list[i]];
      if (!t) continue;
      aspon = true;
      if (t.hv < t.max) return false;
    }
    return aspon;
  }
  function kapitolaPostup(c, klic) {
    var list = KAPITOLY[klic] || [], m = 0, n = 0;
    list.forEach(function (p) {
      if (skryta(p + '.html') || !c.t[p]) return;
      n += c.t[p].max; m += c.t[p].hv;
    });
    return [m, n];
  }
  function rocnikHotovy(c, dir) {
    var d = slozky(), aspon = false;
    for (var p in d) {
      if (!d.hasOwnProperty(p) || d[p] !== dir || skryta(p)) continue;
      var t = c.t[p.replace(/\.html$/, '')];
      if (!t) continue;
      aspon = true;
      if (t.hv < t.max) return false;
    }
    return aspon;
  }
  function rocnikPostup(c, dir) {
    var d = slozky(), m = 0, n = 0;
    for (var p in d) {
      if (!d.hasOwnProperty(p) || d[p] !== dir || skryta(p)) continue;
      var t = c.t[p.replace(/\.html$/, '')];
      if (t) { m += t.hv; n += t.max; }
    }
    return [m, n];
  }
  function rocnikNavstiven(c, dir) {
    var d = slozky(), aspon = false;
    for (var p in d) {
      if (!d.hasOwnProperty(p) || d[p] !== dir || skryta(p)) continue;
      aspon = true;
      if (!c.s.navstevy[p]) return false;
    }
    return aspon;
  }
  function tri(c, p) { var t = c.t[p]; return !!(t && t.hv >= t.max); }

  // Pomocné „továrny“ na odznaky s prahem a ukazatelem postupu.
  function prah(id, ik, n, p, sk, hodnota, kolik, tajny) {
    return { id: id, ik: ik, n: n, p: p, sk: sk, tajny: !!tajny,
      f: function (c) { return hodnota(c) >= kolik; },
      pr: tajny ? null : function (c) { return [Math.min(hodnota(c), kolik), kolik]; } };
  }
  function kapitola(id, ik, n, klic, sk, popis) {
    return { id: id, ik: ik, n: n, p: popis, sk: sk,
      f: function (c) { return kapitolaHotova(c, klic); },
      pr: function (c) { return kapitolaPostup(c, klic); } };
  }
  function rocnik(id, ik, n, dir, popis) {
    return { id: id, ik: ik, n: n, p: popis, sk: 'rocniky',
      f: function (c) { return rocnikHotovy(c, dir); },
      pr: function (c) { return rocnikPostup(c, dir); } };
  }
  function tajny(id, ik, n, p, f) { return { id: id, ik: ik, n: n, p: p, sk: 'tajne', tajny: true, f: f }; }
  function znak(k) { return function (c) { return !!c.cit.znaky[k]; }; }

  var SKUPINY_ODZNAKU = [
    ['zacatky', 'Začátky'],
    ['trenink', 'Tréninky a série'],
    ['kviz', 'Kvíz se životy'],
    ['hry', 'Hry na čas'],
    ['pravidelnost', 'Pravidelnost'],
    ['temata', 'Objevování témat'],
    ['hvezdy', 'Hvězdičky'],
    ['kapitoly', 'Kapitoly'],
    ['rocniky', 'Ročníky'],
    ['urovne', 'Úrovně a XP'],
    ['sberatel', 'Sběratel'],
    ['tajne', 'Tajné odznaky']
  ];

  var ODZNAKY = [
    // Začátky
    prah('prvni-krok', '👣', 'První krok', 'Otevři první téma.', 'zacatky', function (c) { return c.navstev; }, 1),
    prah('zahrivaci-kolo', '🎯', 'Zahřívací kolo', 'Dokonči první kolo kvízu se životy.', 'zacatky', function (c) { return c.cit.kola || 0; }, 1),
    prah('prvni-hvezda', '⭐', 'První hvězda', 'Získej první hvězdičku.', 'zacatky', function (c) { return c.hvezdy; }, 1),
    prah('rozjezd', '🚀', 'Rozjezd', 'Dosáhni úrovně 2.', 'zacatky', function (c) { return c.uroven; }, 2),
    prah('prvni-rekord', '📈', 'První rekord', 'Vytvoř si první rekord v tréninku nebo hře na čas.', 'zacatky', function (c) { return (c.cit.rekordy || 0) + c.maxSerie + c.hraTemat; }, 1),
    prah('prvni-hra', '⏱️', 'Proti času', 'Dohraj první hru na čas.', 'zacatky', function (c) { return (c.cit.hry || 0) + c.hraTemat; }, 1),

    // Tréninky a série
    prah('petka', '✋', 'Pětka v řadě', 'Série 5 správných odpovědí v libovolném tréninku.', 'trenink', function (c) { return c.maxSerie; }, 5),
    prah('desitka', '🔟', 'Desítka', 'Série 10 v libovolném tréninku.', 'trenink', function (c) { return c.maxSerie; }, 10),
    prah('dvacitka', '🎳', 'Dvacítka', 'Série 20 v libovolném tréninku.', 'trenink', function (c) { return c.maxSerie; }, 20),
    prah('neomylny', '🧠', 'Neomylný', 'Série 25 v libovolném tréninku.', 'trenink', function (c) { return c.maxSerie; }, 25),
    prah('maratonec', '🏃', 'Maratonec', 'Série 50 v libovolném tréninku.', 'trenink', function (c) { return c.maxSerie; }, 50),
    prah('stovka', '💯', 'Stovka', 'Série 100 v libovolném tréninku.', 'trenink', function (c) { return c.maxSerie; }, 100),
    prah('vsestranny', '🧩', 'Všestranný', 'Série aspoň 5 v pěti různých tématech.', 'trenink', function (c) { return c.serie5; }, 5),
    prah('polyhistor', '📚', 'Polyhistor', 'Série aspoň 5 v patnácti různých tématech.', 'trenink', function (c) { return c.serie5; }, 15),
    prah('specialista', '🎓', 'Specialista', 'Série aspoň 10 v deseti různých tématech.', 'trenink', function (c) { return c.serie10; }, 10),
    prah('expert', '🏵️', 'Expert', 'Série aspoň 20 v pěti různých tématech.', 'trenink', function (c) { return c.serie20; }, 5),
    prah('rekordy-10', '📊', 'Lovec rekordů', 'Překonej svůj rekord 25krát.', 'trenink', function (c) { return c.cit.rekordy || 0; }, 25),
    prah('rekordy-100', '🏅', 'Nenasytný', 'Překonej svůj rekord 200krát.', 'trenink', function (c) { return c.cit.rekordy || 0; }, 200),

    // Kvíz se životy
    prah('kola-5', '🎲', 'Kvízová rozcvička', 'Dokonči 5 kol kvízu.', 'kviz', function (c) { return c.cit.kola || 0; }, 5),
    prah('kola-25', '🎰', 'Kvízový nadšenec', 'Dokonči 25 kol kvízu.', 'kviz', function (c) { return c.cit.kola || 0; }, 25),
    prah('kola-100', '🏛️', 'Kvízová legenda', 'Dokonči 100 kol kvízu.', 'kviz', function (c) { return c.cit.kola || 0; }, 100),
    prah('bez-skrabnuti', '🛡️', 'Bez škrábnutí', 'Dokonči kolo kvízu bez ztráty života.', 'kviz', function (c) { return c.cit.bezChyby || 0; }, 1),
    prah('bez-chyby-10', '💎', 'Čistý štít', 'Dokonči 10 kol kvízu bez ztráty života.', 'kviz', function (c) { return c.cit.bezChyby || 0; }, 10),
    prah('hattrick', '🎩', 'Kvízový hattrick', 'Kolo bez chyby ve třech různých tématech.', 'kviz', function (c) { return c.bezChybyTemat; }, 3),
    prah('bez-chyby-v-rade', '🔗', 'Tři v řadě', 'Tři kola bez chyby hned po sobě.', 'kviz', function (c) { return c.cit.maxBezChybyVRade || 0; }, 3),
    prah('kviz-temata-5', '🚩', 'Kvízový cestovatel', 'Dokonči kolo kvízu v pěti různých tématech.', 'kviz', function (c) { return c.kvizTemat; }, 5),
    prah('kviz-temata-20', '🌍', 'Kvízový světoběžník', 'Dokonči kolo kvízu ve dvaceti různých tématech.', 'kviz', function (c) { return c.kvizTemat; }, 20),
    prah('nevzdavam', '💪', 'Nevzdávám se', 'Po prohraném kole dokonči kolo kvízu téhož tématu.', 'kviz', function (c) { return c.cit.poProhre ? 1 : 0; }, 1),
    prah('kola-den', '📆', 'Kvízový den', 'Dokonči pět kol kvízu v jednom dni.', 'kviz', function (c) { return c.cit.maxKolDen || 0; }, 5),

    // Hry na čas
    prah('rychle-prsty', '⚡', 'Rychlé prsty', 'Aspoň 50 bodů ve hře na 60 s.', 'hry', function (c) { return c.hra[60]; }, 50),
    prah('blesk', '🌩️', 'Blesk', 'Aspoň 100 bodů ve hře na 60 s.', 'hry', function (c) { return c.hra[60]; }, 100),
    prah('dve-minuty', '⏲️', 'Dvě minuty slávy', 'Aspoň 150 bodů ve hře na 120 s.', 'hry', function (c) { return c.hra[120]; }, 150),
    prah('tri-minuty', '🕒', 'Tři minuty soustředění', 'Aspoň 250 bodů ve hře na 180 s.', 'hry', function (c) { return c.hra[180]; }, 250),
    prah('vytrvalec', '🧗', 'Vytrvalec', 'Aspoň 200 bodů ve hře na 300 s.', 'hry', function (c) { return c.hra[300]; }, 200),
    prah('pet-minut', '🏔️', 'Pět minut na vrcholu', 'Aspoň 400 bodů ve hře na 300 s.', 'hry', function (c) { return c.hra[300]; }, 400),
    prah('rekordman', '🏆', 'Rekordman', 'Překonej svůj rekord ve hře na čas třikrát.', 'hry', function (c) { return c.cit.rekordyHra || 0; }, 3),
    prah('hrac', '🎮', 'Hráč', 'Získej body ve hrách na čas ve třech různých tématech.', 'hry', function (c) { return c.hraTemat; }, 3),
    prah('hry-20', '🕹️', 'Herní maraton', 'Dohraj 20 her na čas.', 'hry', function (c) { return c.cit.hry || 0; }, 20),
    prah('termo-u3', '♨️', 'Horká hlava', 'Aspoň 100 bodů ve hře na čas na nejvyšší úrovni (1. termodynamický zákon).', 'hry', function (c) { return c.hraUrovne; }, 100),

    // Pravidelnost
    prah('dny-3', '🔥', 'Tři dny v řadě', 'Trénuj tři dny po sobě.', 'pravidelnost', function (c) { return c.nejSerieDnu; }, 3),
    prah('dny-7', '📅', 'Týden fyziky', 'Trénuj sedm dní po sobě.', 'pravidelnost', function (c) { return c.nejSerieDnu; }, 7),
    prah('dny-14', '🗓️', 'Dva týdny', 'Trénuj čtrnáct dní po sobě.', 'pravidelnost', function (c) { return c.nejSerieDnu; }, 14),
    prah('dny-30', '🌕', 'Dlouhý dech', 'Trénuj třicet dní po sobě.', 'pravidelnost', function (c) { return c.nejSerieDnu; }, 30),
    prah('dnu-10', '✅', 'Deset dní', 'Trénuj celkem deset různých dní.', 'pravidelnost', function (c) { return c.dnu; }, 10),
    prah('dnu-50', '📘', 'Padesát dní', 'Trénuj celkem padesát různých dní.', 'pravidelnost', function (c) { return c.dnu; }, 50),
    prah('dnu-100', '📗', 'Sto dní', 'Trénuj celkem sto různých dní.', 'pravidelnost', function (c) { return c.dnu; }, 100),
    prah('pilny-den', '🐝', 'Pilný den', 'Deset tréninkových záznamů nebo kol kvízu v jednom dni.', 'pravidelnost', function (c) { return c.maxZaDen; }, 10),

    // Objevování témat
    prah('zvedavec', '🔍', 'Zvědavec', 'Otevři pět různých témat v jednom dni.', 'temata', function (c) { return c.maxDnesTemat; }, 5),
    prah('pruzkumnik', '🧭', 'Průzkumník', 'Otevři 10 různých témat.', 'temata', function (c) { return c.navstev; }, 10),
    prah('cestovatel', '🗺️', 'Cestovatel', 'Otevři 25 různých témat.', 'temata', function (c) { return c.navstev; }, 25),
    prah('objevitel', '🛸', 'Objevitel', 'Otevři 40 různých témat.', 'temata', function (c) { return c.navstev; }, 40),
    { id: 'navst-kvinta', ik: '🚲', n: 'Kvintou křížem krážem', p: 'Otevři všechna témata kvinty.', sk: 'temata', f: function (c) { return rocnikNavstiven(c, 'kvinta'); } },
    { id: 'navst-oktava', ik: '🛰️', n: 'Oktávou křížem krážem', p: 'Otevři všechna témata oktávy.', sk: 'temata', f: function (c) { return rocnikNavstiven(c, 'oktava'); } },
    { id: 'navst-mereni', ik: '🧰', n: 'Měřič', p: 'Otevři všechna témata sekce Měření.', sk: 'temata', f: function (c) { return rocnikNavstiven(c, 'mereni'); } },

    // Hvězdičky
    prah('hvezdy-10', '🌟', 'Hvězdná desítka', 'Získej 10 hvězdiček.', 'hvezdy', function (c) { return c.hvezdy; }, 10),
    prah('hvezdy-25', '✨', 'Souhvězdí', 'Získej 25 hvězdiček.', 'hvezdy', function (c) { return c.hvezdy; }, 25),
    prah('hvezdy-50', '🌌', 'Mléčná dráha', 'Získej 50 hvězdiček.', 'hvezdy', function (c) { return c.hvezdy; }, 50),
    prah('hvezdy-100', '🪐', 'Galaxie', 'Získej 100 hvězdiček.', 'hvezdy', function (c) { return c.hvezdy; }, 100),
    prah('tri-1', '🥉', 'Tři hvězdy', 'Získej u jednoho tématu všechny tři hvězdičky.', 'hvezdy', function (c) { return c.tri; }, 1),
    prah('tri-5', '🥈', 'Pět dokonalých', 'Tři hvězdičky u pěti témat.', 'hvezdy', function (c) { return c.tri; }, 5),
    prah('tri-15', '🥇', 'Patnáct dokonalých', 'Tři hvězdičky u patnácti témat.', 'hvezdy', function (c) { return c.tri; }, 15),
    prah('tri-30', '👑', 'Třicet dokonalých', 'Tři hvězdičky u třiceti témat.', 'hvezdy', function (c) { return c.tri; }, 30),

    // Kapitoly
    kapitola('kap-uvod', '🧮', 'Pevné základy', 'uvod', 'kapitoly', 'Všechny hvězdičky v kapitole Úvod (kvinta).'),
    kapitola('kap-kinematika', '🏎️', 'Mistr pohybu', 'kinematika', 'kapitoly', 'Všechny hvězdičky v kapitole Kinematika.'),
    kapitola('kap-dynamika', '⚙️', 'Mistr sil', 'dynamika', 'kapitoly', 'Všechny hvězdičky v kapitole Dynamika.'),
    kapitola('kap-newton', '🍎', 'Newtonovec', 'newton', 'kapitoly', 'Všechny hvězdičky u všech tří Newtonových zákonů.'),
    kapitola('kap-navody', '📐', 'Pečlivý počtář', 'navody', 'kapitoly', 'Všechny hvězdičky v Návodech (zaokrouhlování, zpracování a nepřímé měření).'),
    kapitola('kap-laborky', '🧪', 'Laborant', 'laborky', 'kapitoly', 'Všechny hvězdičky u laboratorních prací v sekci Měření.'),
    kapitola('kap-opticke', '🔬', 'Mistr optických soustav', 'opticke', 'kapitoly', 'Všechny hvězdičky v kapitole Optické soustavy.'),
    kapitola('kap-optik', '👓', 'Optik', 'optik', 'kapitoly', 'Všechny hvězdičky u zrcadel, čoček a lupy.'),
    kapitola('kap-pristroje', '🔭', 'Pozorovatel', 'pristroje', 'kapitoly', 'Všechny hvězdičky u mikroskopu i dalekohledu.'),
    kapitola('kap-vlnova', '🌊', 'Vlnař', 'vlnova', 'kapitoly', 'Všechny hvězdičky v kapitole Vlnová optika.'),
    kapitola('kap-zareni', '🌈', 'Paprsek', 'zareni', 'kapitoly', 'Všechny hvězdičky v kapitole Elektromagnetické záření.'),
    kapitola('kap-atomova', '☢️', 'Mistr mikrosvěta', 'atomova', 'kapitoly', 'Všechny hvězdičky v kapitole Atomová a částicová fyzika.'),
    kapitola('kap-kvantovy', '🌀', 'Kvantový skok', 'kvantovy', 'kapitoly', 'Všechny hvězdičky u Bohrova modelu, fotoelektrického jevu a kvantových čísel.'),
    kapitola('kap-atom', '🧿', 'Stavitel atomu', 'atom', 'kapitoly', 'Všechny hvězdičky u modelů atomu, spektra vodíku a Bohrova modelu.'),
    kapitola('kap-teplo', '🌡️', 'Termodynamik', 'teplo', 'kapitoly', 'Všechny hvězdičky u 1. termodynamického zákona.'),
    kapitola('kap-magnet', '🧲', 'Magnetik', 'magnet', 'kapitoly', 'Všechny hvězdičky u částic v magnetickém poli.'),

    // Ročníky
    rocnik('roc-mereni', '📏', 'Měření hotové', 'mereni', 'Všechny hvězdičky v sekci Měření.'),
    rocnik('roc-kvinta', '5️⃣', 'Kvinta hotová', 'kvinta', 'Všechny hvězdičky v kvintě.'),
    rocnik('roc-sexta', '6️⃣', 'Sexta hotová', 'sexta', 'Všechny hvězdičky v sextě.'),
    rocnik('roc-septima', '7️⃣', 'Septima hotová', 'septima', 'Všechny hvězdičky v septimě.'),
    rocnik('roc-oktava', '8️⃣', 'Oktáva hotová', 'oktava', 'Všechny hvězdičky v oktávě.'),
    { id: 'kompletista', ik: '🎖️', n: 'Kompletista', p: 'Všechny hvězdičky na celém webu.', sk: 'rocniky',
      f: function (c) { return c.hvezdyMax > 0 && c.hvezdy >= c.hvezdyMax; },
      pr: function (c) { return [c.hvezdy, c.hvezdyMax]; } },

    // Úrovně a XP
    prah('lvl-5', '🔹', 'Elektron', 'Dosáhni úrovně 5.', 'urovne', function (c) { return c.uroven; }, 5),
    prah('lvl-10', '🔸', 'Proton', 'Dosáhni úrovně 10.', 'urovne', function (c) { return c.uroven; }, 10),
    prah('lvl-15', '🟠', 'Jádro', 'Dosáhni úrovně 15.', 'urovne', function (c) { return c.uroven; }, 15),
    prah('lvl-20', '⚛️', 'Atomík', 'Dosáhni úrovně 20.', 'urovne', function (c) { return c.uroven; }, 20),
    prah('lvl-25', '☀️', 'Hvězda', 'Dosáhni úrovně 25.', 'urovne', function (c) { return c.uroven; }, 25),
    prah('xp-1000', '💡', 'Tisícovka', 'Nasbírej 1 000 XP.', 'urovne', function (c) { return c.xp; }, 1000),
    prah('xp-5000', '🔋', 'Pět tisíc', 'Nasbírej 5 000 XP.', 'urovne', function (c) { return c.xp; }, 5000),
    prah('xp-10000', '💥', 'Deset tisíc', 'Nasbírej 10 000 XP.', 'urovne', function (c) { return c.xp; }, 10000),

    // Sběratel
    prah('sber-10', '🎒', 'Sběratel', 'Získej 10 odznaků.', 'sberatel', function (c) { return c.odznaku; }, 10),
    prah('sber-25', '🧳', 'Vášnivý sběratel', 'Získej 25 odznaků.', 'sberatel', function (c) { return c.odznaku; }, 25),
    prah('sber-50', '🏺', 'Muzejník', 'Získej 50 odznaků.', 'sberatel', function (c) { return c.odznaku; }, 50),
    prah('sber-75', '🗿', 'Kurátor', 'Získej 75 odznaků.', 'sberatel', function (c) { return c.odznaku; }, 75),

    // Tajné
    tajny('posledni-zivot', '❤️‍🩹', 'Na poslední život', 'Kolo kvízu dokončené s jediným zbývajícím životem.', function (c) { return (c.cit.posledniZivot || 0) >= 1; }),
    tajny('fenix', '🐦‍🔥', 'Fénix', 'Dokončené kolo kvízu hned po třech prohraných kolech za sebou.', function (c) { return !!c.cit.fenix; }),
    tajny('houzevnaty', '🪨', 'Houževnatý', 'Deset prohraných kol kvízu, a pořád to zkoušíš.', function (c) { return (c.cit.prohry || 0) >= 10; }),
    tajny('sova', '🦉', 'Noční sova', 'Trénink po desáté večer.', znak('sova')),
    tajny('pulnoc', '🧛', 'Půlnoční fyzik', 'Trénink mezi půlnocí a čtvrtou ráno. Nezapomeň se vyspat!', znak('pulnoc')),
    tajny('ptace', '🐓', 'Ranní ptáče', 'Trénink mezi pátou a sedmou ráno.', znak('ptace')),
    tajny('poledne', '🕛', 'Přesně v poledne', 'Trénink ve čtvrthodině po dvanácté.', znak('poledne')),
    tajny('pi', '🥧', 'Den π', 'Trénink 14. března: Den π a narozeniny Alberta Einsteina.', znak('pi')),
    tajny('silvestr', '🎆', 'Fyzika do nového roku', 'Trénink na Silvestra nebo na Nový rok.', znak('silvestr')),
    tajny('vanoce', '🎄', 'Štědrý fyzik', 'Trénink na Štědrý den.', znak('vanoce')),
    tajny('patek13', '🐈‍⬛', 'Pátek třináctého', 'Trénink v pátek třináctého. Pověry neplatí, fyzika ano.', znak('patek13')),
    tajny('tma', '🌑', 'Temná strana', 'Trénink v tmavém vzhledu.', znak('tma')),
    tajny('obe-strany', '☯️', 'Obě strany', 'Trénink ve světlém i v tmavém vzhledu.', function (c) { return !!(c.cit.znaky.tma && c.cit.znaky.svetlo); }),
    tajny('kapsa', '📱', 'Fyzika do kapsy', 'Trénink na mobilu i na počítači.', function (c) { return !!(c.cit.znaky.mobil && c.cit.znaky.pocitac); }),
    tajny('vikend', '🛋️', 'Víkendový fyzik', 'Trénink v sobotu i v neděli téhož víkendu.', function (c) { return c.vikend; }),
    tajny('navrat', '🔁', 'Zpátky ve hře', 'Návrat k tréninku po pauze aspoň dvou týdnů.', znak('navrat')),
    tajny('presne-100', '🎱', 'Přesná trefa', 'Přesně kulatý počet XP: násobek 1 000.', function (c) { return c.xp > 0 && c.xp % 1000 === 0; }),
    tajny('sedm-sedm', '🍀', 'Sedm a sedm', 'Nejlepší série v tréninku je přesně 77.', function (c) { return c.maxSerie === 77; }),
    tajny('svetlo', '🌠', 'Rychlost světla', 'Série aspoň 30 v tréninku k elektromagnetickému záření.', function (c) { return !!(c.t['spektrum-em-zareni'] && c.t['spektrum-em-zareni'].serie >= 30); }),
    tajny('foton', '🔆', 'Foton v cíli', 'Tři hvězdičky u fotoelektrického jevu i laseru.', function (c) { return tri(c, 'fotoelektricky-jev') && tri(c, 'laser'); }),
    tajny('kun', '🐴', 'Akce a reakce', 'Tři hvězdičky u třetího Newtonova zákona.', function (c) { return tri(c, 'treti-newtonuv-zakon'); }),
    tajny('superrychlik', '🐆', 'Superrychlík', 'Aspoň 150 bodů ve hře na 60 s.', function (c) { return c.hra[60] >= 150; })
  ];

  // Prověří podmínky a zapíše nově získané odznaky; vrátí jejich seznam.
  function zkontrolujOdznaky(s) {
    if (!s) return [];
    if (!s.odznaky || typeof s.odznaky !== 'object') s.odznaky = {};
    var nove = [];
    // Dvakrát: odznaky „Sběratel“ závisí na počtu odznaků získaných v prvním průchodu.
    for (var kolo = 0; kolo < 2; kolo++) {
      var c = kontext(s);
      ODZNAKY.forEach(function (o) {
        if (s.odznaky[o.id]) return;
        var ok = false;
        try { ok = !!o.f(c); } catch (e) {}
        if (ok) { s.odznaky[o.id] = dnes(); nove.push(o); }
      });
    }
    ulozStav(s);
    return nove;
  }

  function pocetOdznaku(s) {
    var z = 0, vid = 0, taj = 0, tajZ = 0;
    var o = (s && s.odznaky) || {};
    ODZNAKY.forEach(function (d) {
      if (d.tajny) { taj++; if (o[d.id]) { tajZ++; z++; vid++; } }
      else { vid++; if (o[d.id]) z++; }
    });
    return { ziskano: z, viditelnych: vid, tajnych: taj, tajnychZiskano: tajZ, celkem: ODZNAKY.length };
  }

  function oznamOdznaky(nove) {
    if (nove.length > 3) {
      oznameni('Nové odznaky: ' + nove.length, nove.slice(0, 3).map(function (o) { return o.n; }).join(', ') + '…', 'radost');
      return;
    }
    nove.forEach(function (o) {
      oznameni((o.tajny ? 'Tajný odznak: ' : 'Odznak: ') + o.n, o.p, null, o.ik);
    });
  }

  function datum(d) {
    var p = String(d || '').split('-');
    return p.length === 3 ? (+p[2]) + '. ' + (+p[1]) + '. ' + p[0] : '';
  }

  var dialog = null;
  function otevriOdznaky() {
    var s = stav();
    if (!s || !document.body) return;
    zkontrolujOdznaky(s);
    var c = kontext(s), poc = pocetOdznaku(s);
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'hra-odz-dlg';
      dialog.addEventListener('click', function (ev) { if (ev.target === dialog) dialog.close(); });
      document.body.appendChild(dialog);
    }
    dialog.innerHTML = '';
    var hl = el('div', 'hra-odz-hlava');
    var ik = el('span', 'hra-odz-hlava-ik'); ik.innerHTML = atomik(48, 'radost');
    hl.appendChild(ik);
    var ht = el('div');
    ht.appendChild(el('h2', null, 'Moje odznaky'));
    ht.appendChild(el('p', null, 'Získáno ' + poc.ziskano + ' z ' + poc.viditelnych + ' · tajných nalezeno ' + poc.tajnychZiskano + ' z ' + poc.tajnych));
    hl.appendChild(ht);
    var zav = el('button', 'hra-odz-zavrit', '×');
    zav.type = 'button'; zav.setAttribute('aria-label', 'Zavřít');
    zav.addEventListener('click', function () { dialog.close(); });
    hl.appendChild(zav);
    dialog.appendChild(hl);

    var telo = el('div', 'hra-odz-telo');
    SKUPINY_ODZNAKU.forEach(function (sk) {
      var vSkupine = ODZNAKY.filter(function (o) { return o.sk === sk[0]; });
      var ukazat = vSkupine.filter(function (o) { return !o.tajny || s.odznaky[o.id]; });
      var sekce = el('section', 'hra-odz-sk');
      var z = vSkupine.filter(function (o) { return s.odznaky[o.id]; }).length;
      sekce.appendChild(el('h3', null, sk[1] + ' · ' + z + ' / ' + (sk[0] === 'tajne' ? vSkupine.length : ukazat.length)));
      if (sk[0] === 'tajne') {
        sekce.appendChild(el('p', 'hra-odz-tajne-txt', z < vSkupine.length
          ? 'Tajné odznaky se ukážou, až je získáš. Zbývá ještě ' + (vSkupine.length - z) + '. Zkoušej různé věci!'
          : 'Všechny tajné odznaky jsou nalezené!'));
      }
      var mrizka = el('div', 'hra-odz-mrizka');
      ukazat.forEach(function (o) {
        var ma = !!s.odznaky[o.id];
        var k = el('div', 'hra-odz' + (ma ? ' ma' : ''));
        k.appendChild(el('span', 'hra-odz-ik', o.ik));
        var tx = el('div', 'hra-odz-tx');
        tx.appendChild(el('b', null, o.n));
        tx.appendChild(el('span', null, o.p));
        if (ma) tx.appendChild(el('small', null, 'Získáno ' + datum(s.odznaky[o.id])));
        else if (o.pr) {
          var pr = null;
          try { pr = o.pr(c); } catch (e) {}
          if (pr && pr[1] > 0) {
            var bar = el('span', 'hra-odz-bar'); var i = el('i');
            i.style.width = Math.round(100 * Math.min(pr[0], pr[1]) / pr[1]) + '%';
            bar.appendChild(i);
            tx.appendChild(bar);
            tx.appendChild(el('small', null, cislo(pr[0]) + ' / ' + cislo(pr[1])));
          }
        }
        k.appendChild(tx);
        mrizka.appendChild(k);
      });
      if (ukazat.length) sekce.appendChild(mrizka);
      telo.appendChild(sekce);
    });
    dialog.appendChild(telo);
    if (dialog.showModal) { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
    zav.focus();
  }

  // ---------- lišta a panely ----------

  // Ročník žáka (1 = kvinta / 1. ročník … 4 = oktáva / 4. ročník) podle třídy zadané při registraci.
  // Třída je volný text, proto se zkouší víc zápisů: „1.A“, „5.A“ (osmileté), „V.A“, „Kvinta“, „kvinta B“…
  // Primu až kvartu (osmileté „1.–4.“ nižšího gymnázia) od čtyřletého studia rozlišit nejde,
  // číslo 1–4 i římské I–IV se proto berou jako 1.–4. ročník čtyřletého studia.
  // Nerozpoznaná třída vrátí null a výzva se pak vybírá jako dřív ze všech ročníků.
  function rocnikZTridy(trida) {
    var t = String(trida || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    if (!t) return null;
    if (/kvint/.test(t)) return 1;
    if (/sext/.test(t)) return 2;
    if (/septim/.test(t)) return 3;
    if (/oktav/.test(t)) return 4;
    var m = /^(\d)/.exec(t);
    if (m) { var n = +m[1]; return n >= 1 && n <= 4 ? n : n >= 5 && n <= 8 ? n - 4 : null; }
    m = /^(viii|vii|vi|v|iv|iii|ii|i)(?![a-z])/.exec(t);
    if (m) { var r = { i: 1, ii: 2, iii: 3, iv: 4, v: 1, vi: 2, vii: 3, viii: 4 }[m[1]]; return r || null; }
    return null;
  }

  // Ročník, do kterého téma patří. Měření: laboratorní práce podle ročníku, ve kterém se dělají;
  // návody (zaokrouhlování, zpracování měření…) patří všem od kvinty.
  var ROCNIK_SLOZKY = { kvinta: 1, sexta: 2, septima: 3, oktava: 4, mereni: 1 };
  var ROCNIK_MERENI = { 'va-charakteristika-diod.html': 3 };
  function rocnikTematu(page) {
    var d = slozky()[page];
    if (d === 'mereni' && ROCNIK_MERENI[page]) return ROCNIK_MERENI[page];
    return ROCNIK_SLOZKY[d] || null;
  }

  // Denní výzva: každý den (pro každého žáka jinak) jedno téma s tréninkem.
  // Přihlášený žák se zadaným ročníkem (nebo s rozpoznanou třídou) dostane jen téma svého ročníku, a když tam už nic
  // k procvičení nezbývá, téma z nižšího ročníku. Nikdy ne z vyššího ročníku.
  function denniVyzva(s) {
    var kandidati = Object.keys(mapa()).filter(function (p) { return jeTema(p) && !skryta(p); });
    if (!kandidati.length) return null;
    // Ročník zadaný při registraci (nebo v účtu) má přednost, jinak se odhadne z třídy.
    var a = auth(), u = uzivatel() || {};
    var rocnik = (a && a.getRocnik && a.getRocnik(u)) || rocnikZTridy(u.className);
    var skupiny;
    if (rocnik) {
      kandidati = kandidati.filter(function (p) { var r = rocnikTematu(p); return r && r <= rocnik; });
      if (!kandidati.length) return null;
      skupiny = [
        kandidati.filter(function (p) { return rocnikTematu(p) === rocnik; }),
        kandidati.filter(function (p) { return rocnikTematu(p) < rocnik; })
      ];
    } else {
      // Bez známé třídy má přednost ročník, ve kterém žák naposledy byl.
      var dir = s.posledni ? slozky()[s.posledni] : null;
      skupiny = [kandidati.filter(function (p) { return slozky()[p] === dir; }), kandidati];
    }
    skupiny = skupiny.map(function (g) {
      // Nenabízet totéž, co tlačítko „Pokračovat“, pokud je z čeho vybírat.
      var jine = g.filter(function (p) { return p !== s.posledni; });
      return jine.length ? jine : g;
    }).filter(function (g) { return g.length; });
    if (!skupiny.length) return null;
    // První skupina, ve které ještě něco chybí do tří hvězdiček; jinak první neprázdná.
    var vyber = null;
    for (var i = 0; i < skupiny.length && !vyber; i++) {
      var nedodelane = skupiny[i].filter(function (p) { return tema(p, s).hv < 3; });
      if (nedodelane.length) {
        var navstivene = nedodelane.filter(function (p) { return s.navstevy[p]; });
        vyber = navstivene.length ? navstivene : nedodelane;
      }
    }
    if (!vyber) vyber = skupiny[0];
    vyber = vyber.slice().sort();
    var h = 0, d = dnes() + (uzivatel() || {}).id;
    for (var j = 0; j < d.length; j++) h = (h * 31 + d.charCodeAt(j)) >>> 0;
    return vyber[h % vyber.length];
  }


  function nazev(page, s) {
    var n = s.navstevy[page];
    if (n && n.t) return n.t;
    var r = { kvinta: 'kvinta', sexta: 'sexta', septima: 'septima', oktava: 'oktáva', mereni: 'měření' }[slozky()[page]];
    return 'nové téma' + (r ? ' (' + r + ')' : '');
  }

  function hlaska(s, t, lv) {
    var u = uzivatel() || {};
    var jmeno = (u.name || u.username || '').split(' ')[0];
    var chybi = lv.od + lv.potreba - t.xp;
    var dnesTrenink = !!s.dny[dnes()];
    var h = [];
    h.push((jmeno ? 'Ahoj, ' + jmeno + '! ' : 'Ahoj! ') + 'Do úrovně ' + (lv.n + 1) + ' ti chybí ' + cislo(chybi) + ' XP.');
    if (!dnesTrenink && t.serieDnu > 0) h.push('Dnes ještě žádný trénink. Udrž sérii ' + t.serieDnu + ' ' + den(t.serieDnu) + '!');
    else if (!dnesTrenink) h.push('Jeden trénink denně a série dní poroste.');
    else h.push('Dnes už máš trénink za sebou. Série: ' + t.serieDnu + ' ' + den(t.serieDnu) + '.');
    return h;
  }

  function lista(s, t, lv) {
    var bar = el('div', 'hra-lista');
    var ik = el('span', 'hra-lista-ik'); ik.innerHTML = atomik(34);
    bar.appendChild(ik);
    var lvl = el('span', 'hra-uroven');
    lvl.appendChild(el('b', null, 'Úroveň ' + lv.n));
    var xpw = el('span', 'hra-xp');
    var xpb = el('span', 'hra-xp-bar'); var xpi = el('i'); xpi.style.width = Math.round(100 * lv.v / lv.potreba) + '%';
    xpb.appendChild(xpi);
    xpw.appendChild(xpb);
    xpw.appendChild(el('span', 'hra-xp-txt', cislo(lv.v) + ' / ' + cislo(lv.potreba) + ' XP'));
    lvl.appendChild(xpw);
    bar.appendChild(lvl);
    var st = el('span', 'hra-stat hra-ohen', '🔥 ' + t.serieDnu + ' ' + den(t.serieDnu));
    st.title = 'Dny po sobě s tréninkem (v tomto prohlížeči)';
    bar.appendChild(st);
    var hv = el('span', 'hra-stat hra-hv', '★ ' + t.hv + ' / ' + t.hvMax);
    hv.title = 'Hvězdičky za všechna témata';
    bar.appendChild(hv);
    var oz = el('button', 'hra-stat hra-odz-btn');
    oz.type = 'button';
    var poc = pocetOdznaku(s);
    oz.textContent = '🏅 ' + poc.ziskano + ' / ' + poc.viditelnych;
    oz.title = 'Moje odznaky';
    oz.setAttribute('aria-label', 'Moje odznaky: ' + poc.ziskano + ' z ' + poc.viditelnych);
    oz.addEventListener('click', otevriOdznaky);
    bar.appendChild(oz);
    bar.appendChild(el('span', 'hra-stat hra-celkem', cislo(t.xp) + ' XP celkem'));
    return bar;
  }

  function panelUvod(s, t, lv) {
    var p = el('div', 'hra-uvod');
    var ik = el('div', 'hra-uvod-ik'); ik.innerHTML = atomik(120, 'radost');
    p.appendChild(ik);
    var bub = el('div', 'hra-bublina');
    bub.appendChild(el('h2', null, 'Atomík'));
    hlaska(s, t, lv).forEach(function (r) { bub.appendChild(el('p', null, r)); });
    var akce = el('div', 'hra-akce');
    if (s.posledni && !skryta(s.posledni)) {
      var a1 = el('a', 'hra-tl', 'Pokračovat: ' + nazev(s.posledni, s) + ' →');
      a1.href = url(s.posledni);
      akce.appendChild(a1);
    }
    var v = denniVyzva(s);
    if (v) {
      var tv = tema(v, s);
      var a2 = el('a', 'hra-tl hra-vyzva', 'Denní výzva: ' + nazev(v, s) + (tv.dalsi && tv.hv > 0 ? ' (' + tv.dalsi + ')' : ''));
      a2.href = url(v);
      akce.appendChild(a2);
    }
    if (akce.childNodes.length) bub.appendChild(akce);
    p.appendChild(bub);
    return p;
  }

  function panelTema(s, page) {
    var t = tema(page, s);
    var p = el('div', 'hra-tema');
    p.appendChild(el('span', 'hra-tema-hv', hvezdy(t.hv, t.max)));
    var txt = t.hv >= t.max
      ? (t.max === 3 ? 'Všechny tři hvězdičky. Skvělé!' : 'Téma je prošlé.')
      : 'Další hvězdička: ' + t.dalsi + '.';
    if (t.trenink) txt += ' Nejlepší série: ' + t.serie + (t.hra ? ', hra: ' + t.hra + ' b.' : '') + '.';
    p.appendChild(el('span', 'hra-tema-txt', txt));
    return p;
  }

  function hvezdyKaret(s) {
    var karty = document.querySelectorAll('.topic-card');
    for (var i = 0; i < karty.length; i++) {
      var k = karty[i];
      var a = k.querySelector('a.btn[href]');
      var stary = k.querySelector('.hra-karta');
      if (stary) stary.parentNode.removeChild(stary);
      if (!a) continue;
      var page = (a.getAttribute('href') || '').split('#')[0].split('?')[0].split('/').pop();
      var znacka = null;
      if (ROZCESTNIKY[page]) {
        var dir = ROZCESTNIKY[page], hv = 0, max = 0;
        vsechnaTemata().forEach(function (p) {
          if (slozky()[p] !== dir || skryta(p)) return;
          var t = tema(p, s); hv += t.hv; max += t.max;
        });
        if (!max) continue;
        znacka = el('span', 'hra-karta', '★ ' + hv + ' / ' + max);
        znacka.title = hv + ' ' + hvezdicek(hv) + ' z ' + max;
      } else if (jeTema(page)) {
        var tt = tema(page, s);
        znacka = el('span', 'hra-karta' + (tt.hv >= tt.max ? ' hotovo' : ''), hvezdy(tt.hv, tt.max));
        znacka.title = tt.hv >= tt.max ? 'Hotovo' : 'Další hvězdička: ' + tt.dalsi;
      }
      if (!znacka) continue;
      var body = k.querySelector('.topic-body') || k;
      body.insertBefore(znacka, body.firstChild);
    }
  }

  function uklid() {
    var x = document.querySelectorAll('.hra-lista, .hra-uvod, .hra-tema, .hra-karta');
    for (var i = 0; i < x.length; i++) x[i].parentNode.removeChild(x[i]);
    document.documentElement.classList.remove('hra-zap');
  }

  function vykresli() {
    if (!document.body) return;
    vykresliTlacitko();
    uklid();
    var s = stav();
    kvizVykresli();
    if (!s || !s.zap) return;
    document.documentElement.classList.add('hra-zap');
    var wrap = document.querySelector('.wrap');
    if (!wrap) return;
    var t = soucty(s), lv = uroven(t.xp);
    var page = strankaTady();

    var bar = lista(s, t, lv);
    // Lišta jde pod plovoucí ovládání (účet, vzhled), před „Zpět na rozcestník“ / nadpis.
    var po = wrap.querySelector(':scope > .back-link') || wrap.querySelector(':scope > .hero') || wrap.querySelector(':scope > .brand');
    wrap.insertBefore(bar, po || null);

    if (page === 'index.html' || page === '' ) {
      var hero = wrap.querySelector(':scope > .hero');
      wrap.insertBefore(panelUvod(s, t, lv), hero ? hero.nextSibling : bar.nextSibling);
    } else if (jeTema(page)) {
      var brand = wrap.querySelector(':scope > .brand') || wrap.querySelector(':scope > .hero');
      var pt = panelTema(s, page);
      if (brand) wrap.insertBefore(pt, brand.nextSibling); else wrap.insertBefore(pt, bar.nextSibling);
    }
    hvezdyKaret(s);
  }

  // ---------- start ----------

  function start() {
    pridejCss();
    var u = uzivatel();
    if (u && lsGet(K_CEKA)) {
      lsDel(K_CEKA);
      var s = stav();
      if (!s.zap) {
        s.zap = true; ulozStav(s);
        var nOdz = zkontrolujOdznaky(s).length;
        setTimeout(function () { uvitani(nOdz); }, 400);
      }
    }
    if (u) zaznamenejNavstevu();
    napojReport();
    napojKviz();
    zkontrolujZisk(true);
    vykresli();
    // Tlačítko vzhledu, lišta účtu a skrývání karet se vkládají asynchronně — překreslit po nich.
    setTimeout(vykresli, 0);
  }

  function napojUdalosti() {
    var a = auth();
    if (a && a.onChange) a.onChange(function () { zaznamenejNavstevu(); zkontrolujZisk(true); vykresli(); });
    // Synchronizace s účtem může dorovnat rekordy z jiného zařízení — přepočítat potichu.
    document.addEventListener('fyzika:scores-updated', function () { zkontrolujZisk(true); });
    window.addEventListener('storage', function (e) {
      var u = uzivatel();
      if (u && e.key === klic(u)) vykresli();
    });
  }

  window.FyzikaHra = {
    zapnuto: zapnuto,
    prepni: prepni,
    _rocnikZTridy: function (t) { return rocnikZTridy(t); },
    _vyzva: function () { var s = stav(); return s ? denniVyzva(s) : null; },
    prekresli: vykresli,
    pravidla: PRAVIDLA,
    _tema: function (p) { var s = stav(); return s ? tema(p, s) : null; },
    _soucty: function () { var s = stav(); return s ? soucty(s) : null; },
    _uroven: uroven,
    odznaky: function () { return ODZNAKY; },
    otevriOdznaky: function () { otevriOdznaky(); }
  };

  napojUdalosti();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
