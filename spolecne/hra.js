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
 * - hra na čas: 5 XP za bod nejlepšího výsledku, nejvýš 60 bodů → 300 XP,
 * - první návštěva tématu: 20 XP, každý den s tréninkem: 30 XP,
 * - hvězdičky u tématu s tréninkem: ★ téma otevřeno nebo jakýkoli výsledek,
 *   ★★ série aspoň 5 (nebo hra aspoň 8 bodů), ★★★ série aspoň 10 (nebo hra aspoň 15 bodů);
 *   téma bez tréninku má jedinou hvězdičku za otevření,
 * - kvíz se životy: kolo má 10 otázek a 3 životy; špatná odpověď i „Nevím“ stojí život.
 *   Dokončené kolo dá 20 XP + 10 XP za každý zbývající život (bez chyby 50 XP);
 *   za kvíz jednoho tématu lze získat nejvýš 100 XP denně. Tyto XP jsou zatím jen v tomto prohlížeči.
 */
(function () {
  'use strict';
  if (window.FyzikaHra) return;

  var PRAVIDLA = {
    xpSerie: 10, maxSerie: 50,
    xpHra: 5, maxHra: 60,
    xpNavsteva: 20, xpDen: 30,
    hvezda2Serie: 5, hvezda3Serie: 10,
    hvezda2Hra: 8, hvezda3Hra: 15,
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
    vykresli();
    if (s.zap) uvitani();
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
    ulozStav(s);
  }

  function zaznamenejTrenink() {
    var s = stav();
    if (!s) return;
    var d = dnes();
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
    fs.report = function () {
      var r = puvodni.apply(this, arguments);
      try {
        if (uzivatel()) {
          zaznamenejTrenink();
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
    if (!s.zap) return;
    vykresli();
    if (potichu || t.xp <= pred) return;
    var u1 = uroven(pred).n, u2 = uroven(t.xp).n;
    if (u2 > u1) oznameni('Nová úroveň ' + u2 + '!', '+' + cislo(t.xp - pred) + ' XP. Jen tak dál.', 'radost');
    else oznameni('+' + cislo(t.xp - pred) + ' XP', 'Nový rekord se počítá.', null);
  }

  // ---------- oznámení ----------

  var oznBox = null, oznTimer = null;
  function oznameni(nadpis, text, nalada) {
    if (!document.body) return;
    if (!oznBox) {
      oznBox = el('div', 'hra-ozn');
      oznBox.setAttribute('role', 'status');
      oznBox.setAttribute('aria-live', 'polite');
      document.body.appendChild(oznBox);
    }
    oznBox.innerHTML = '';
    var ik = el('span', 'hra-ozn-ik'); ik.innerHTML = atomik(44, nalada);
    var tx = el('span', 'hra-ozn-tx');
    tx.appendChild(el('b', null, nadpis));
    if (text) tx.appendChild(el('span', null, text));
    oznBox.appendChild(ik); oznBox.appendChild(tx);
    oznBox.classList.remove('vidi'); void oznBox.offsetWidth; oznBox.classList.add('vidi');
    clearTimeout(oznTimer);
    oznTimer = setTimeout(function () { oznBox.classList.remove('vidi'); }, 3800);
  }

  function uvitani() {
    var s = stav(); if (!s) return;
    var t = soucty(s), lv = uroven(t.xp);
    oznameni('Herní režim je zapnutý', 'Úroveň ' + lv.n + ', ' + cislo(t.xp) + ' XP. Body se počítají i z dřívějších rekordů.', 'radost');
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
    if (kv.srdicka <= 0) {
      kv.srdicka = 0; kv.konec = 'prohra'; kv.zamer = true;
      kv.rada = RADY_PROHRA[Math.floor(Math.random() * RADY_PROHRA.length)];
    } else if (kv.odpovedi >= PRAVIDLA.otazekVKole) {
      kv.konec = 'vyhra'; kv.zamer = true;
      kv.xp = odmenaZaKolo(kv.srdicka);
    }
    kvizVykresli();
    if (kv.konec === 'vyhra') setTimeout(zkontrolujZisk, 60);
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

  // ---------- lišta a panely ----------

  function denniVyzva(s) {
    var kandidati = Object.keys(mapa()).filter(function (p) { return jeTema(p) && !skryta(p); });
    if (!kandidati.length) return null;
    // Přednost má ročník, ve kterém žák naposledy byl.
    var dir = s.posledni ? slozky()[s.posledni] : null;
    var rocnik = kandidati.filter(function (p) { return slozky()[p] === dir; });
    if (rocnik.length > 1) kandidati = rocnik;
    // Nenabízet totéž, co tlačítko „Pokračovat“, pokud je z čeho vybírat.
    var jine = kandidati.filter(function (p) { return p !== s.posledni; });
    if (jine.length) kandidati = jine;
    var nedodelane = kandidati.filter(function (p) { return tema(p, s).hv < 3; });
    var navstivene = nedodelane.filter(function (p) { return s.navstevy[p]; });
    var vyber = navstivene.length ? navstivene : nedodelane.length ? nedodelane : kandidati;
    vyber.sort();
    var h = 0, d = dnes() + (uzivatel() || {}).id;
    for (var i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) >>> 0;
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
      if (!s.zap) { s.zap = true; ulozStav(s); setTimeout(uvitani, 400); }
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
    prekresli: vykresli,
    pravidla: PRAVIDLA,
    _tema: function (p) { var s = stav(); return s ? tema(p, s) : null; },
    _soucty: function () { var s = stav(); return s ? soucty(s) : null; },
    _uroven: uroven
  };

  napojUdalosti();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
