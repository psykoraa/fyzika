/*
 * Fyzika — klientská část přihlašování a ukládání výsledků.
 *
 * Neobsahuje žádné tajemství ani oprávnění: vše podstatné kontroluje server.
 * Údaje o uživateli (jméno, role) jsou zde jen pro zobrazení — server roli vždy ověřuje sám.
 *
 * Dva možné servery (volí se v config.js položkou BACKEND):
 *  - 'apps-script': Google Apps Script (vlastní hesla a registrace) — původní řešení,
 *  - 'firebase': přihlášení školním Google účtem a databáze Firestore (spolecne/firebase-backend.js).
 * Statistiky návštěv jdou v obou případech na Apps Script (API_URL).
 * Pro vyzkoušení jde backend v tomto prohlížeči přepnout adresou s ?backend=firebase
 * (zpět ?backend=apps-script); volba se pamatuje v localStorage.
 *
 * Vložení do stránky (do <head>, před skripty stránky):
 *   <script src="config.js"></script>
 *   <script src="auth.js"></script>
 *
 * Když backend nefunguje nebo není nastaven, web běží dál a výsledky zůstávají v localStorage.
 */
(function () {
  'use strict';

  var CFG = window.FYZIKA_CONFIG || {};
  var API_URL = String(CFG.API_URL || '').trim();
  var APPS_OK = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(API_URL);
  var BACKEND_KEY = 'fyzika-backend';
  var BACKEND = (function () {
    var fbOk = !!(CFG.FIREBASE && CFG.FIREBASE.projectId && CFG.FIREBASE.apiKey);
    var def = CFG.BACKEND === 'firebase' ? 'firebase' : 'apps-script';
    var m = /[?&]backend=(firebase|apps-script)(?:&|#|$)/.exec(location.search);
    if (m) { if (m[1] === def) lsDel(BACKEND_KEY); else lsSet(BACKEND_KEY, m[1]); }
    var b = lsGet(BACKEND_KEY) || def;
    return b === 'firebase' && fbOk ? 'firebase' : (APPS_OK ? 'apps-script' : (fbOk ? 'firebase' : 'apps-script'));
  })();
  var FIREBASE = BACKEND === 'firebase';
  var ENABLED = FIREBASE || APPS_OK;
  var ATTEMPT_TIMEOUT_MS = 20000; // úspěšný dotaz trvá obvykle 1–8 s; "ztracený" visí 30–60 s
  var PUBLIC_ACTIONS = { login: 1, registerStart: 1, registerFinish: 1, resetStart: 1, resetFinish: 1, getPageConfig: 1 };
  var RE_LOCAL_PAGE = /^[a-z0-9-]+\.html$/;
  var FRESH_RESULTS_MS = 30000; // výsledky načtené před chvílí (typicky při přihlášení) se znovu nestahují

  // Do jaké složky patří jednotlivé stránky (vzhledem ke kořeni webu) — potřeba,
  // aby odkazy na přihlášení/administraci/rozcestník fungovaly správně bez ohledu
  // na to, ve které složce zrovna žije aktuální stránka. index.html zůstává
  // v kořeni webu (GitHub Pages ho tam potřebuje pro základní adresu webu),
  // proto tam žádný záznam nemá.
  var PAGE_DIR = {
    'admin.html': 'ucet',
    'prihlaseni.html': 'ucet',
    'kvinta.html': 'rozcestniky',
    'mereni.html': 'rozcestniky',
    'oktava.html': 'rozcestniky',
    'sexta.html': 'rozcestniky',
    'septima.html': 'rozcestniky',
    'zaokrouhlovani-vysledku.html': 'mereni',
    'zpracovani-mereni.html': 'mereni',
    'neprime-mereni.html': 'mereni',
    'krabicka-multivitaminu.html': 'mereni',
    'plastove-disky.html': 'mereni',
    'va-charakteristika-diod.html': 'mereni',
    'pravidla-pro-vyuzivani-ai.html': 'mereni',
    'jak-psat-protokol.html': 'mereni',
    'kalkulacka-fx82cex.html': 'kvinta',
    'prevody-jednotek.html': 'kvinta',
    'skladani-vektoru.html': 'kvinta',
    'grafy-rovnomerneho-pohybu.html': 'kvinta',
    'prumerna-okamzita-rychlost.html': 'kvinta',
    'grafy-rovnomerne-zrychleneho-pohybu.html': 'kvinta',
    'pohyb-po-kruznici.html': 'kvinta',
    'sila.html': 'kvinta',
    'prvni-newtonuv-zakon.html': 'kvinta',
    'druhy-newtonuv-zakon.html': 'kvinta',
    'treti-newtonuv-zakon.html': 'kvinta',
    'hybnost.html': 'kvinta',
    'treci-sila.html': 'kvinta',
    'dostrediva-sila.html': 'kvinta',
    'neinercialni-soustavy.html': 'kvinta',
    'prvni-termodynamicky-zakon.html': 'sexta',
    'castice-v-magnetickem-poli.html': 'septima',
    'kulova-zrcadla.html': 'oktava',
    'cocky.html': 'oktava',
    'zorny-uhel-a-lupa.html': 'oktava',
    'mikroskop.html': 'oktava',
    'dalekohled.html': 'oktava',
    'difrakce-svetla.html': 'oktava',
    'interference-svetla.html': 'oktava',
    'polarizace-svetla.html': 'oktava',
    'spektrum-em-zareni.html': 'oktava',
    'druhy-zareni.html': 'oktava',
    'spektra-latek.html': 'oktava',
    'zareni-cerneho-telesa.html': 'oktava',
    'zarovka-v-praxi.html': 'oktava',
    'rozmery-v-mikrosvete.html': 'oktava',
    'vazebna-energie.html': 'oktava',
    'modely-atomu.html': 'oktava',
    'spektrum-vodiku.html': 'oktava',
    'bohruv-model.html': 'oktava',
    'fotoelektricky-jev.html': 'oktava',
    'vlnove-vlastnosti-castic.html': 'oktava',
    'kvantova-mechanika.html': 'oktava',
    'kvantova-cisla.html': 'oktava',
    'laser.html': 'oktava',
    'castice-a-interakce.html': 'oktava'
  };

  // auth.js vždy žije na <kořen webu>/spolecne/auth.js — z jeho vlastní (absolutní)
  // adresy si tak spočítáme kořen webu, ať se stránka, která auth.js načetla,
  // nachází v libovolné složce. document.currentScript je platný jen během
  // synchronního běhu tohoto <script> tagu (proto se čte hned tady, na začátku),
  // ale vypočtená hodnota se dá bezpečně použít kdykoli později.
  var SITE_ROOT = (function () {
    var src = document.currentScript && document.currentScript.src;
    if (!src) return '';
    return src.replace(/spolecne\/auth\.js(?:[?#].*)?$/, '');
  })();

  // Absolutní adresa dané stránky (bare název souboru, např. "admin.html") bez
  // ohledu na to, odkud se volá. Když je SITE_ROOT prázdný (auth.js se výjimečně
  // nenačetl klasickým <script src="…">), spadne zpátky na starší chování —
  // odkaz relativní ke stejné složce.
  function pageUrl(file) {
    if (!SITE_ROOT) return file;
    var dir = PAGE_DIR[file];
    return SITE_ROOT + (dir ? dir + '/' : '') + file;
  }

  var K = {
    token: 'fyzika-auth-token',
    user: 'fyzika-auth-user',
    pages: 'fyzika-page-config',
    owner: 'fyzika-scores-owner',
    results: 'fyzika-my-results',
    visitor: 'fyzika-stats-visitor',
    backend: 'fyzika-auth-backend',     // ke kterému serveru patří uložené přihlášení
    pending: 'fyzika-pending-results',  // neodeslané výsledky (Firebase) — odešlou se při příští návštěvě
    legacy: 'fyzika-legacy-token'       // admin: přihlášení ke starému serveru (statistiky, převod dat)
  };

  // Kde si jednotlivé aplety drží nejlepší výsledky v localStorage.
  // d = disciplína na serveru, key = klíč v localStorage, field = položka v uloženém JSON objektu.
  var SCORE_MAP = {
    'prevody-jednotek.html': [
      { d: 'serie', key: 'fyzika:prevody-jednotek:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:prevody-jednotek:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:prevody-jednotek:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:prevody-jednotek:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:prevody-jednotek:game-bests', field: '300' }
    ],
    'pohyb-po-kruznici.html': [
      { d: 'serie', key: 'fyzika:pohyb-po-kruznici:stats', field: 'bestStreak' }
    ],
    'prvni-termodynamicky-zakon.html': [
      { d: 'serie', key: 'fyzika:prvni-termodynamicky-zakon:stats', field: 'bestStreak' },
      // hra na čas: zvlášť každá úroveň (u1–u3) a délka hry; field = '<úroveň>-<sekundy>'
      { d: 'hra-u1-60s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '1-60' },
      { d: 'hra-u1-120s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '1-120' },
      { d: 'hra-u1-180s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '1-180' },
      { d: 'hra-u1-300s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '1-300' },
      { d: 'hra-u2-60s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '2-60' },
      { d: 'hra-u2-120s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '2-120' },
      { d: 'hra-u2-180s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '2-180' },
      { d: 'hra-u2-300s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '2-300' },
      { d: 'hra-u3-60s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '3-60' },
      { d: 'hra-u3-120s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '3-120' },
      { d: 'hra-u3-180s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '3-180' },
      { d: 'hra-u3-300s', key: 'fyzika:prvni-termodynamicky-zakon:game-bests', field: '3-300' }
    ],
    'sila.html': [
      { d: 'serie', key: 'fyzika:sila:stats', field: 'bestStreak' }
    ],
    'prvni-newtonuv-zakon.html': [
      { d: 'serie', key: 'fyzika:prvni-newtonuv-zakon:stats', field: 'bestStreak' }
    ],
    'druhy-newtonuv-zakon.html': [
      { d: 'serie', key: 'fyzika:druhy-newtonuv-zakon:stats', field: 'bestStreak' }
    ],
    'treti-newtonuv-zakon.html': [
      { d: 'serie', key: 'fyzika:treti-newtonuv-zakon:stats', field: 'bestStreak' }
    ],
    'hybnost.html': [
      { d: 'serie', key: 'fyzika:hybnost:stats', field: 'bestStreak' }
    ],
    'treci-sila.html': [
      { d: 'serie', key: 'fyzika:treci-sila:stats', field: 'bestStreak' }
    ],
    'dostrediva-sila.html': [
      { d: 'serie', key: 'fyzika:dostrediva-sila:stats', field: 'bestStreak' }
    ],
    'neinercialni-soustavy.html': [
      { d: 'serie', key: 'fyzika:neinercialni-soustavy:stats', field: 'bestStreak' }
    ],
    'skladani-vektoru.html': [
      { d: 'serie', key: 'fyzika:skladani-vektoru:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:skladani-vektoru:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:skladani-vektoru:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:skladani-vektoru:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:skladani-vektoru:game-bests', field: '300' }
    ],
    'kalkulacka-fx82cex.html': [
      { d: 'serie', key: 'fyzika:kalkulacka-fx82cex:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:kalkulacka-fx82cex:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:kalkulacka-fx82cex:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:kalkulacka-fx82cex:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:kalkulacka-fx82cex:game-bests', field: '300' }
    ],
    'zaokrouhlovani-vysledku.html': [
      { d: 'serie', key: 'fyzika:zaokrouhlovani-vysledku:stats', field: 'bestStreak' }
    ],
    'krabicka-multivitaminu.html': [
      { d: 'serie', key: 'fyzika:krabicka-multivitaminu:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:krabicka-multivitaminu:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:krabicka-multivitaminu:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:krabicka-multivitaminu:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:krabicka-multivitaminu:game-bests', field: '300' }
    ],
    'plastove-disky.html': [
      { d: 'serie', key: 'fyzika:plastove-disky:stats', field: 'bestStreak' }
    ],
    'zpracovani-mereni.html': [
      { d: 'serie', key: 'fyzika:zpracovani-mereni:stats', field: 'bestStreak' }
    ],
    'grafy-rovnomerneho-pohybu.html': [
      { d: 'serie', key: 'fyzika:grafy-rovnomerneho-pohybu:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:grafy-rovnomerneho-pohybu:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:grafy-rovnomerneho-pohybu:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:grafy-rovnomerneho-pohybu:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:grafy-rovnomerneho-pohybu:game-bests', field: '300' }
    ],
    'grafy-rovnomerne-zrychleneho-pohybu.html': [
      { d: 'serie', key: 'fyzika:grafy-rovnomerne-zrychleneho-pohybu:stats', field: 'bestStreak' },
      { d: 'serie-priklady', key: 'fyzika:grafy-rovnomerne-zrychleneho-pohybu:stats-priklady', field: 'bestStreak' }
    ],
    'kulova-zrcadla.html': [
      { d: 'serie', key: 'fyzika:kulova-zrcadla:stats', field: 'bestStreak' }
    ],
    'cocky.html': [
      { d: 'serie', key: 'fyzika:cocky:stats', field: 'bestStreak' }
    ],
    'spektrum-em-zareni.html': [
      { d: 'serie', key: 'fyzika:spektrum-em-zareni:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:spektrum-em-zareni:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:spektrum-em-zareni:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:spektrum-em-zareni:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:spektrum-em-zareni:game-bests', field: '300' }
    ],
    'druhy-zareni.html': [
      { d: 'serie', key: 'fyzika:druhy-zareni:stats', field: 'bestStreak' }
    ],
    'spektra-latek.html': [
      { d: 'serie', key: 'fyzika:spektra-latek:stats', field: 'bestStreak' }
    ],
    'zareni-cerneho-telesa.html': [
      { d: 'serie', key: 'fyzika:zareni-cerneho-telesa:stats', field: 'bestStreak' }
    ],
    'zarovka-v-praxi.html': [
      { d: 'serie', key: 'fyzika:zarovka-v-praxi:stats', field: 'bestStreak' }
    ],
    'rozmery-v-mikrosvete.html': [
      { d: 'serie', key: 'fyzika:rozmery-v-mikrosvete:stats', field: 'bestStreak' }
    ],
    'vazebna-energie.html': [
      { d: 'serie', key: 'fyzika:vazebna-energie:stats', field: 'bestStreak' }
    ],
    'spektrum-vodiku.html': [
      { d: 'serie', key: 'fyzika:spektrum-vodiku:stats', field: 'bestStreak' }
    ],
    'bohruv-model.html': [
      { d: 'serie', key: 'fyzika:bohruv-model:stats', field: 'bestStreak' }
    ],
    'fotoelektricky-jev.html': [
      { d: 'serie', key: 'fyzika:fotoelektricky-jev:stats', field: 'bestStreak' }
    ],
    'vlnove-vlastnosti-castic.html': [
      { d: 'serie', key: 'fyzika:vlnove-vlastnosti-castic:stats', field: 'bestStreak' }
    ],
    'kvantova-cisla.html': [
      { d: 'serie', key: 'fyzika:kvantova-cisla:stats', field: 'bestStreak' },
      { d: 'hra-60s', key: 'fyzika:kvantova-cisla:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:kvantova-cisla:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:kvantova-cisla:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:kvantova-cisla:game-bests', field: '300' }
    ],
    'laser.html': [
      { d: 'serie', key: 'fyzika:laser:stats', field: 'bestStreak' }
    ],
    'castice-a-interakce.html': [
      { d: 'hra-60s', key: 'fyzika:castice-a-interakce:game-bests', field: '60' },
      { d: 'hra-120s', key: 'fyzika:castice-a-interakce:game-bests', field: '120' },
      { d: 'hra-180s', key: 'fyzika:castice-a-interakce:game-bests', field: '180' },
      { d: 'hra-300s', key: 'fyzika:castice-a-interakce:game-bests', field: '300' }
    ]
  };

  // ---------- localStorage (vždy v try/catch — může být zakázaný) ----------

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function lsJson(k) {
    try { var raw = lsGet(k); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }

  // Jednorázová migrace starých názvů klíčů (před sjednocením na "fyzika:stránka:druh" —
  // "meritko" byl název prevody-jednotek.html předtím, než dostala dnešní jméno; ostatní
  // klíče neměly společnou předponu vůbec). Běží synchronně hned při načtení auth.js
  // (v <head>, dřív než skript stránky vůbec začne číst svoje výsledky), takže žádný
  // pozdější kód už starý název nikdy neuvidí. Bezpečné volat opakovaně: když nový klíč
  // už existuje nebo starý neexistuje, nic nedělá.
  var OLD_SCORE_KEYS = [
    ['meritko-stats', 'fyzika:prevody-jednotek:stats'],
    ['meritko-game-bests', 'fyzika:prevody-jednotek:game-bests'],
    ['vektory-stats', 'fyzika:skladani-vektoru:stats'],
    ['vektory-game-bests', 'fyzika:skladani-vektoru:game-bests'],
    ['kalkulacka-fx82cex-stats', 'fyzika:kalkulacka-fx82cex:stats'],
    ['kalkulacka-fx82cex-game-bests', 'fyzika:kalkulacka-fx82cex:game-bests'],
    ['zaokrouhlovani-stats', 'fyzika:zaokrouhlovani-vysledku:stats'],
    ['zpracovani-mereni-stats', 'fyzika:zpracovani-mereni:stats']
  ];
  (function migrateScoreKeys() {
    OLD_SCORE_KEYS.forEach(function (pair) {
      if (lsGet(pair[1]) !== null) return;
      var old = lsGet(pair[0]);
      if (old === null) return;
      lsSet(pair[1], old);
      lsDel(pair[0]);
    });
  })();

  function currentPage() {
    var p = location.pathname.split('/').pop() || '';
    try { p = decodeURIComponent(p); } catch (e) {}
    return p || 'index.html';
  }

  // ---------- stav přihlášení ----------

  var netStatus = 'unknown'; // 'ok' | 'offline'
  var listeners = [];

  // Token a údaje o uživateli: při "Zůstat přihlášen" v localStorage (přežije zavření prohlížeče),
  // jinak v sessionStorage (zmizí se zavřením prohlížeče/karty). Server má navíc vlastní expiraci.
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  function sessionIsTemporary() { return !!ssGet(K.token); }
  function authGet(k) { return sessionIsTemporary() ? ssGet(k) : lsGet(k); }

  // U Firebase je "token" jen náhodná značka, že je uživatel přihlášený; skutečné přihlášení
  // drží knihovna Firebase. Přihlášení k jinému serveru, než je právě zvolený, se nepočítá.
  function getToken() {
    var t = authGet(K.token);
    if ((authGet(K.backend) || 'apps-script') !== BACKEND) return null;
    return t && /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null;
  }
  function getUser() {
    if (!getToken()) return null;
    var u;
    try { u = JSON.parse(authGet(K.user) || 'null'); } catch (e) { u = null; }
    return u && typeof u === 'object' && u.id ? u : null;
  }
  function notify() {
    listeners.forEach(function (fn) { try { fn(getUser()); } catch (e) {} });
    renderBar();
  }
  function setSession(token, user, remember) {
    lsDel(K.token); lsDel(K.user); ssDel(K.token); ssDel(K.user); lsDel(K.backend); ssDel(K.backend);
    if (remember) { lsSet(K.token, token); lsSet(K.user, JSON.stringify(user)); lsSet(K.backend, BACKEND); }
    else { ssSet(K.token, token); ssSet(K.user, JSON.stringify(user)); ssSet(K.backend, BACKEND); }
    notify();
  }
  function setUser(user) {
    var before = authGet(K.user);
    var after = JSON.stringify(user);
    if (before === after) return;
    if (sessionIsTemporary()) ssSet(K.user, after); else lsSet(K.user, after);
    notify();
  }
  function clearSession() {
    var had = !!getToken();
    lsDel(K.token); lsDel(K.user); ssDel(K.token); ssDel(K.user); lsDel(K.backend); ssDel(K.backend);
    lsDel(K.results); ssDel(K.results);
    if (had) notify();
  }
  function setNetStatus(s) {
    if (netStatus !== s) { netStatus = s; renderBar(); }
  }

  // ---------- volání API ----------

  function apiError(code, message) {
    var e = new Error(message || code);
    e.code = code;
    return e;
  }

  // Apps Script občas dotaz "ztratí": po desítkách sekund vrátí chybovou stránku Googlu (404),
  // případně odpověď pro GET. Úspěšné dotazy přitom trvají pár sekund. Proto se každý pokus
  // vzdá po ATTEMPT_TIMEOUT_MS a dotaz se zopakuje. Každé volání nese náhodné "rid" — server si
  // odpověď k němu 2 minuty pamatuje, takže opakovaný dotaz se NEPROVEDE podruhé (ani zápis,
  // přihlášení nebo registrace), jen se vrátí stejná odpověď.
  var MAX_RETRIES = 3;

  function newRid() {
    var a = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(a);
    var s = '';
    for (var i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2);
    return s; // 32 hex znaků
  }

  function api(action, data) {
    if (!ENABLED) return Promise.reject(apiError('disabled', 'Přihlašování zatím není nastavené.'));
    if (FIREBASE) return LEGACY_ACTIONS[action] ? legacyApi(action, data) : fbApi(action, data);
    return appsApi(action, data, getToken(), true);
  }

  // Dotaz na Apps Script. main = hlavní přihlášení webu (jinak admin u starého serveru při Firebase).
  function appsApi(action, data, token, main) {
    if (!APPS_OK) return Promise.reject(apiError('disabled', 'Starý server není nastavený.'));
    var body = {};
    if (data) for (var k in data) if (Object.prototype.hasOwnProperty.call(data, k)) body[k] = data[k];
    body.action = action;
    if (token && !PUBLIC_ACTIONS[action] && body.token === undefined) body.token = token;
    body.rid = newRid();
    var payload = JSON.stringify(body);

    function attempt(n) {
      return callOnce(action, payload, ATTEMPT_TIMEOUT_MS).then(null, function (err) {
        if (n >= MAX_RETRIES) throw err;
        if (window.console) console.warn('[FyzikaAuth] ' + action + ': opakuji (' + (n + 1) + '/' + MAX_RETRIES + ')');
        return new Promise(function (resolve) { setTimeout(resolve, 1000 * (n + 1)); })
          .then(function () { return attempt(n + 1); });
      });
    }

    return attempt(0).then(function (res) {
      if (!res || typeof res !== 'object') throw apiError('network', 'Neplatná odpověď serveru.');
      if (res.ok) return res;
      if (main && body.token && (res.error === 'auth_required' || res.error === 'session_expired' || res.error === 'inactive')) {
        clearSession();
      }
      if (main && res.error === 'password_change_required') goToPasswordChange();
      throw apiError(res.error || 'error', res.message || 'Neznámá chyba.');
    });
  }

  // ---------- Firebase ----------

  // Modul se načítá až podle potřeby (přihlášený uživatel, přihlašovací stránka). Přes new Function,
  // aby starší prohlížeč bez import() nespadl už při načtení tohoto souboru.
  var fbModule = null;
  function fb() {
    if (!fbModule) {
      fbModule = Promise.resolve().then(function () {
        return new Function('u', 'return import(u)')(SITE_ROOT + 'spolecne/firebase-backend.js?v=1');
      }).then(null, function (e) {
        fbModule = null;
        if (window.console) console.warn('[FyzikaAuth] firebase-backend.js: ' + (e && e.message));
        setNetStatus('offline');
        throw apiError('network', 'Nepodařilo se načíst přihlašování. Zkontrolujte připojení k internetu.');
      });
    }
    return fbModule;
  }

  function fbApi(action, data) {
    return fb().then(function (m) { return m.call(action, data || {}); }).then(function (res) {
      setNetStatus('ok');
      return res;
    }, function (e) {
      if (!e || !e.code) e = apiError('error', (e && e.message) || 'Neznámá chyba.');
      if (e.kind === 'offline') setNetStatus('offline');
      if (e.code === 'auth_required' || e.code === 'inactive') clearSession();
      throw e;
    });
  }

  // Značka přihlášení pro getToken() (43 znaků jako token Apps Scriptu).
  function newSessionMark() {
    var a = new Uint8Array(32);
    (window.crypto || window.msCrypto).getRandomValues(a);
    var s = '';
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // ---------- starý server při Firebase (jen administrace) ----------
  // Statistiky provozu zatím zůstávají na Apps Scriptu. Admin se k nim přihlásí starým účtem
  // zvlášť; přihlášení platí do zavření prohlížeče (sessionStorage).
  var LEGACY_ACTIONS = { adminTraffic: 1 };

  function legacyApi(action, data) {
    var t = ssGet(K.legacy);
    if (!t) return Promise.reject(apiError('legacy_login_required', 'Pro tuto část se přihlaste starým administrátorským účtem.'));
    return appsApi(action, data, t, false).then(null, function (e) {
      if (e && (e.code === 'auth_required' || e.code === 'session_expired' || e.code === 'inactive' || e.code === 'forbidden')) {
        ssDel(K.legacy);
        e.code = 'legacy_login_required';
      }
      throw e;
    });
  }

  function legacyLogin(username, password) {
    return appsApi('login', { username: username, password: password, remember: false }, null, false).then(function (res) {
      if (!res.user || res.user.role !== 'admin') throw apiError('forbidden', 'Tento účet starého serveru nemá administrátorská oprávnění.');
      ssSet(K.legacy, res.token);
      return res.user;
    });
  }

  // Jeden pokus o volání. Chyba má kind: 'timeout' | 'glitch' (Google vrátil nesmysl) | 'offline'.
  function callOnce(action, payload, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; if (ctrl) ctrl.abort(); }, timeoutMs);
    var glitch = function (msg) { var e = new Error(msg); e.kind = 'glitch'; return e; };

    // text/plain = "jednoduchý" požadavek bez CORS preflightu, který Apps Script neumí.
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: payload,
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw glitch('HTTP ' + r.status);
      return r.text().then(function (text) {
        var res;
        try { res = JSON.parse(text); } catch (e) {
          // Typicky HTML stránka od Googlu (404, chybí autorizace, špatné nasazení…).
          throw glitch('Server nevrátil JSON: ' + text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
        }
        if (!res || typeof res !== 'object') throw glitch('Neplatná odpověď serveru.');
        // Odpověď z doGet = Google požadavek cestou změnil na GET a akce se neprovedla.
        if (res.service === 'fyzika-api' && res.error === undefined) throw glitch('Server vrátil odpověď pro GET.');
        return res;
      });
    }).then(function (res) {
      clearTimeout(timer);
      setNetStatus('ok');
      return res;
    }, function (err) {
      clearTimeout(timer);
      var kind = timedOut ? 'timeout' : (err && err.kind === 'glitch' ? 'glitch' : 'offline');
      if (kind !== 'glitch') setNetStatus('offline');
      // Detail do konzole (F12) pro diagnostiku — neobsahuje heslo ani token.
      if (window.console) console.warn('[FyzikaAuth] ' + action + ': ' + (timedOut ? 'vypršel časový limit' : (err && err.message)));
      var e = kind === 'timeout'
        ? apiError('network', 'Server neodpověděl včas. Zkuste to prosím znovu.')
        : kind === 'glitch'
          ? apiError('network', 'Server Googlu teď neodpověděl správně. Zkuste to prosím znovu.')
          : apiError('network', 'Nepodařilo se spojit se serverem. Zkuste to prosím později.');
      e.kind = kind;
      throw e;
    });
  }

  function goToPasswordChange() {
    if (currentPage() !== 'prihlaseni.html') location.href = pageUrl('prihlaseni.html') + '?zmena=1';
  }

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise(function (resolve) { setTimeout(resolve, ms); })]);
  }

  // ---------- přihlášení / registrace / odhlášení ----------

  // Po přihlášení se na synchronizaci výsledků nečeká — stránka může hned pokračovat (přesměrovat).
  // Server posílá výsledky i konfiguraci stránek rovnou v odpovědi na přihlášení, takže se sloučí
  // bez dalšího dotazu; lepší lokální výsledky se odešlou frontou (při odchodu ze stránky přes sendBeacon).
  function afterLogin(user, res) {
    if (user.mustChangePassword) return Promise.resolve(user);
    if (res && Array.isArray(res.results)) {
      storePageConfig(res);
      cacheMyResults(user, res.results);
      sync(Object.keys(SCORE_MAP), res.results).catch(function () {});
    } else {
      syncAll().catch(function () {}); // starší backend bez výsledků v odpovědi
    }
    // Účet založený před ukládáním ročníku na server: ročník z tohoto prohlížeče se pošle na server.
    // (user.rocnik === null = server ročník umí, ale u účtu chybí; starší server pole vůbec nevrací.)
    if (user.rocnik === null) {
      var mistni = ulozenyRocnik(user);
      if (mistni) ulozRocnik(getRocnik(user)).catch(function () {});
    }
    return Promise.resolve(user);
  }

  // Přihlášení školním Google účtem (jen Firebase). Volat přímo z obsluhy kliknutí — otevírá okno Googlu.
  function loginGoogle(remember) {
    if (!FIREBASE) return Promise.reject(apiError('disabled', 'Přihlášení přes Google není zapnuté.'));
    remember = remember === true;
    return fb().then(function (m) { return m.signIn(remember); }).then(function (res) {
      setNetStatus('ok');
      setSession(newSessionMark(), res.user, remember);
      return afterLogin(res.user, res);
    });
  }

  // Předem načíst knihovny Firebase, aby se okno Googlu otevřelo hned po kliknutí.
  function preloadLogin() {
    if (!FIREBASE) return Promise.resolve(false);
    return fb().then(function (m) { return m.preload(); }, function () { return false; });
  }

  // Doplnění údajů po prvním přihlášení přes Google (jméno, třída, ročník).
  function updateProfile(jmeno, trida, rocnik) {
    var d = {};
    if (jmeno !== undefined && jmeno !== null) d.jmeno = jmeno;
    if (trida !== undefined && trida !== null) d.trida = trida;
    if (rocnik) d.rocnik = +rocnik;
    return api('updateProfile', d).then(function (res) {
      if (rocnik && res.user) setRocnik(rocnik, res.user);
      if (res.user) setUser(res.user);
      return res.user;
    });
  }

  function login(username, password, remember) {
    remember = remember === true;
    return api('login', { username: username, password: password, remember: remember }).then(function (res) {
      setSession(res.token, res.user, remember);
      return afterLogin(res.user, res);
    });
  }

  // Registrace krok 1: server ověří údaje a pošle na školní e-mail ověřovací kód.
  function registerStart(email, jmeno, trida, rocnik) {
    var d = { email: email, jmeno: jmeno, trida: trida };
    if (rocnik) d.rocnik = +rocnik;
    return api('registerStart', d);
  }

  // Registrace krok 2: ověření kódu z e-mailu a založení účtu (rovnou přihlásí).
  function registerFinish(email, kod, jmeno, trida, password, remember, rocnik) {
    remember = remember === true;
    var d = { email: email, kod: kod, jmeno: jmeno, trida: trida, password: password, remember: remember };
    if (rocnik) d.rocnik = +rocnik;
    return api('registerFinish', d).then(function (res) {
      setSession(res.token, res.user, remember);
      if (rocnik && res.user) setRocnik(rocnik, res.user);
      return afterLogin(res.user, res);
    });
  }

  // ---------- ročník (kvinta = 1 … oktáva = 4) ----------
  // Ukládá se ročník a školní rok, ve kterém platil. Aktuální ročník se z nich dopočítá:
  // každého 1. září se automaticky zvýší o jeden (kvinta → sexta → septima → oktáva),
  // po oktávě zůstává oktáva. Server vrací u uživatele user.rocnik (ročník platný teď) a
  // user.rocnikRok (školní rok, kdy to platilo) — ty mají přednost; jinak se použije údaj
  // uložený v tomto prohlížeči (starší server nebo výpadek).
  var ROCNIKY = ['Kvinta / 1. ročník', 'Sexta / 2. ročník', 'Septima / 3. ročník', 'Oktáva / 4. ročník'];
  function skolniRok(d) {
    d = d || new Date();
    return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1; // září = měsíc 8
  }
  function rocnikKlic(user) { return 'fyzika-rocnik:' + user.id; }
  function ulozenyRocnik(user) {
    user = user || getUser();
    if (!user) return null;
    var r = +user.rocnik, rok = +user.rocnikRok;
    if (!(r >= 1 && r <= 4 && rok > 2000)) {
      var o = lsJson(rocnikKlic(user));
      r = o ? +o.r : 0; rok = o ? +o.rok : 0;
    }
    return r >= 1 && r <= 4 && rok > 2000 ? { r: r, rok: rok } : null;
  }
  function getRocnik(user) {
    var u = ulozenyRocnik(user);
    if (!u) return null;
    return Math.max(1, Math.min(4, u.r + (skolniRok() - u.rok)));
  }
  // Uloží ročník jen v tomto prohlížeči (r = null/0 ho smaže).
  function setRocnik(r, user) {
    user = user || getUser();
    if (!user) return false;
    r = +r || 0;
    if (!r) { lsDel(rocnikKlic(user)); return true; }
    if (!(r >= 1 && r <= 4)) return false;
    lsSet(rocnikKlic(user), JSON.stringify({ r: r, rok: skolniRok() }));
    return true;
  }
  // Uloží ročník přihlášeného uživatele na server (a pro jistotu i v prohlížeči).
  // Vrací Promise s { server: true } nebo { server: false }, když server ročník ještě neumí.
  function ulozRocnik(r) {
    var user = getUser();
    r = +r || 0;
    if (!user || !(r >= 0 && r <= 4)) return Promise.reject(apiError('invalid_input', 'Neplatný ročník.'));
    setRocnik(r, user);
    return api('setRocnik', { rocnik: r || '' }).then(function (res) {
      if (res.user) setUser(res.user);
      return { server: true };
    }, function (err) {
      if (err && (err.code === 'unknown_action' || err.code === 'server_not_ready' || err.code === 'disabled')) {
        // starší backend: ročník zůstane jen v prohlížeči; serverové pole u uživatele ho nesmí přebít
        var u = getUser();
        if (u && 'rocnik' in u) { delete u.rocnik; delete u.rocnikRok; setUser(u); }
        return { server: false };
      }
      throw err;
    });
  }

  // Zapomenuté heslo, krok 1: server pošle na školní e-mail kód pro nastavení nového hesla.
  // Odpověď je záměrně stejná, ať už účet na dané adrese existuje, nebo ne (neprozrazuje,
  // kdo je registrovaný): { ok: true, email: '…@gym-kt.cz', validMinutes: 15 }.
  function resetStart(email) {
    return api('resetStart', { email: email });
  }

  // Zapomenuté heslo, krok 2: ověření kódu z e-mailu a nastavení nového hesla.
  // Server vrací { ok: true, token, user } stejně jako login — uživatel je rovnou přihlášen;
  // ostatní zařízení server odhlásí a případné "mustChangePassword" zruší.
  function resetFinish(email, kod, password, remember) {
    remember = remember === true;
    return api('resetFinish', { email: email, kod: kod, password: password, remember: remember }).then(function (res) {
      setSession(res.token, res.user, remember);
      return afterLogin(res.user, res);
    });
  }

  function forgetLocalData() {
    // Na sdíleném počítači nesmí výsledky zůstat dalšímu uživateli — jsou uložené v cloudu.
    wipeLocalScores();
    lsDel(K.owner);
    clearSession();
  }

  function logout() {
    var token = getToken();
    flush(false);
    var p;
    if (FIREBASE) {
      lsDel(K.pending);
      p = withTimeout(fb().then(function (m) { return m.signOut(); }).catch(function () {}), 5000);
    } else {
      p = token ? withTimeout(api('logout', { token: token }).catch(function () {}), 5000) : Promise.resolve();
    }
    return p.then(forgetLocalData);
  }

  // Trvalé smazání vlastního účtu (server vyžaduje heslo).
  function deleteMyAccount(password) {
    queue = [];
    return api('deleteMyAccount', { password: password }).then(function () {
      forgetLocalData();
    });
  }

  function changePassword(oldPassword, newPassword) {
    return api('changePassword', { oldPassword: oldPassword, newPassword: newPassword }).then(function (res) {
      setUser(res.user);
      return afterLogin(res.user);
    });
  }

  function refreshMe() {
    if (!getToken()) return Promise.resolve(null);
    return api('me').then(function (res) { setUser(res.user); return res.user; });
  }

  // ---------- výsledky ----------

  function readLocal(e) {
    var o = lsJson(e.key);
    if (!o || typeof o !== 'object') return null;
    var v = o[e.field];
    return typeof v === 'number' && isFinite(v) ? Math.trunc(v) : null;
  }
  function writeLocal(e, val) {
    var o = lsJson(e.key);
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    o[e.field] = val;
    lsSet(e.key, JSON.stringify(o));
  }
  function wipeLocalScores() {
    Object.keys(SCORE_MAP).forEach(function (p) {
      SCORE_MAP[p].forEach(function (e) { lsDel(e.key); });
    });
  }
  function announceScores(page) {
    try {
      document.dispatchEvent(new CustomEvent('fyzika:scores-updated', { detail: { page: page } }));
    } catch (e) {}
  }

  var lastResults = null;

  // Zná server tuto disciplínu? (seznam posílá spolu s konfigurací stránek). Výsledek neznámé
  // disciplíny by server odmítl — a s ním celou dávku, tedy i výsledky ostatních stránek. Proto se
  // takový výsledek zatím neposílá (zůstává jen v localStorage) a dorovná se při příští synchronizaci,
  // jakmile ho vyučující přidá v Apps Scriptu (list Discipliny). Bez seznamu (starší backend) se posílá vše.
  function knownDiscipline(page, d) {
    if (FIREBASE) return true; // Firestore přijme každou disciplínu ze SCORE_MAP
    var cfg = cachedPageConfig();
    var list = cfg && Array.isArray(cfg.disciplines) ? cfg.disciplines : [];
    if (!list.length) return true;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].page === page && list[i].discipline === d) return true;
    }
    return false;
  }

  // Sloučí lokální a serverové nejlepší výsledky (platí vyšší) pro zadané stránky.
  // preloaded = výsledky ze serveru, které už máme (z odpovědi na přihlášení nebo čerstvé z cache):
  // pak se nic nenačítá a lepší lokální výsledky jdou do fronty místo samostatného čekání na zápis.
  function sync(pages, preloaded) {
    var user = getUser();
    if (!ENABLED || !user || user.mustChangePassword) return Promise.resolve(false);
    var here = currentPage();
    var owner = lsGet(K.owner);
    var wiped = false;
    if (owner && owner !== user.id) {
      // Lokální výsledky patří jinému účtu (sdílený počítač) — nenahrávat je.
      wipeLocalScores();
      wiped = true;
    }
    lsSet(K.owner, user.id);

    if (preloaded) lastResults = preloaded;
    return (preloaded ? Promise.resolve() : loadMyAccount()).then(function () {
      var server = {};
      lastResults.forEach(function (r) { server[r.page + '|' + r.discipline] = r; });
      var push = [];
      var touchedHere = wiped;
      pages.forEach(function (page) {
        (SCORE_MAP[page] || []).forEach(function (e) {
          var local = readLocal(e);
          var sr = server[page + '|' + e.d];
          var sb = sr && typeof sr.best === 'number' ? sr.best : null;
          if (sb !== null && sb > 0 && (local === null || sb > local)) {
            writeLocal(e, sb);
            if (page === here) touchedHere = true;
          } else if (local !== null && local > 0 && (sb === null || local > sb) && knownDiscipline(page, e.d)) {
            push.push({ page: page, discipline: e.d, score: local, attempt: false });
          }
        });
      });
      if (touchedHere) announceScores(here);
      if (!push.length) return true;
      if (preloaded) {
        push.slice(0, 20).forEach(function (it) { queue.push(it); });
        clearTimeout(flushTimer);
        flushTimer = setTimeout(function () { flush(false); }, 300);
        return true;
      }
      return sendResults(push.slice(0, 20)).then(function () { return true; }, function () { return true; });
    }, function (err) {
      if (wiped) announceScores(here);
      throw err;
    });
  }

  function syncAll() { return sync(Object.keys(SCORE_MAP)); }

  function sendResults(items) {
    return api('saveResult', { results: items }).then(function (res) {
      lastResults = res.results || lastResults;
      var u = getUser();
      if (u && res.results) cacheMyResults(u, res.results);
      return res;
    });
  }

  var queue = [];
  var flushTimer = null;

  // Volá aplet, když padne nový nejlepší výsledek (attempt=false) nebo skončí hra (attempt=true).
  // Lokální uložení řeší aplet sám; sem jde jen kopie do cloudu. Chyby se tiše ignorují —
  // při příští synchronizaci se nejlepší lokální výsledek dorovná.
  function report(discipline, score, attempt) {
    statsScore(discipline, score, attempt);
    try {
      if (!ENABLED) return;
      var user = getUser();
      if (!user || user.mustChangePassword) return;
      var page = currentPage();
      if (!SCORE_MAP[page]) return;
      if (!knownDiscipline(page, String(discipline))) return;
      score = Math.trunc(Number(score));
      if (!isFinite(score)) return;
      lsSet(K.owner, user.id);
      attempt = attempt === true;
      var existing = null;
      if (!attempt) {
        for (var i = 0; i < queue.length; i++) {
          if (!queue[i].attempt && queue[i].page === page && queue[i].discipline === discipline) existing = queue[i];
        }
      }
      if (existing) existing.score = Math.max(existing.score, score);
      else queue.push({ page: page, discipline: String(discipline), score: score, attempt: attempt });
      clearTimeout(flushTimer);
      // Série se mění při každé správné odpovědi — posíláme až po chvíli klidu.
      flushTimer = setTimeout(function () { flush(false); }, attempt ? 300 : 4000);
    } catch (e) {}
  }

  function flush(useBeacon) {
    clearTimeout(flushTimer);
    if (!queue.length || !ENABLED) return;
    var token = getToken();
    if (!token) { queue = []; return; }
    var batch = queue.splice(0, 20);
    if (FIREBASE) {
      // Beacon do Firestore poslat nejde: dávka se uloží a smaže, až ji server potvrdí.
      // Když stránka mezitím skončí, odešle se při příští návštěvě (startPending).
      var pend = lsJson(K.pending);
      pend = pend && pend.uid === getUser().id && Array.isArray(pend.items) ? pend.items : [];
      pend = pend.concat(batch).slice(-100);
      lsSet(K.pending, JSON.stringify({ uid: getUser().id, items: pend }));
      sendResults(batch).then(function () { removePending(batch); }, function () {});
      return;
    }
    if (useBeacon && navigator.sendBeacon) {
      try {
        var blob = new Blob([JSON.stringify({ action: 'saveResult', token: token, results: batch })], { type: 'text/plain;charset=utf-8' });
        if (navigator.sendBeacon(API_URL, blob)) return;
      } catch (e) {}
    }
    sendResults(batch).catch(function () {});
  }

  function removePending(batch) {
    var p = lsJson(K.pending);
    if (!p || !Array.isArray(p.items)) return;
    var left = p.items.slice();
    batch.forEach(function (b) {
      for (var i = 0; i < left.length; i++) {
        var x = left[i];
        if (x.page === b.page && x.discipline === b.discipline && x.score === b.score && x.attempt === b.attempt) { left.splice(i, 1); break; }
      }
    });
    if (left.length) lsSet(K.pending, JSON.stringify({ uid: p.uid, items: left })); else lsDel(K.pending);
  }

  // Firebase: výsledky, které se minule nestihly odeslat.
  function startPending() {
    var user = getUser();
    var p = lsJson(K.pending);
    if (!p) return;
    if (!user || p.uid !== user.id || !Array.isArray(p.items)) { lsDel(K.pending); return; }
    var items = p.items.slice(0, 50);
    sendResults(items).then(function () { removePending(items); }, function () {});
  }

  window.addEventListener('pagehide', function () { flush(true); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush(true);
  });

  // ---------- statistiky provozu ----------
  // Návštěva stránky se serveru hlásí jedním "beaconem" až při odchodu ze stránky (nebo při přepnutí
  // karty/aplikace) — kvůli kvótám Apps Scriptu žádný dotaz při načtení. Hlásí se, kolik aktivního
  // času strávil uživatel na jednotlivých záložkách, a události (dokončená hra, nový rekord, video…).
  // Aktivní čas = stránka je vidět a v posledních STATS_IDLE_MS na ní uživatel něco dělal.
  // Návštěvník je náhodné ID v localStorage (bez jména); u přihlášeného server doplní účet a třídu.
  // Admin se neměří — jeho procházení webu by statistiky zkreslovalo.
  // Neměří se ani rozcestníky (STATS_SKIP_PAGES) a návštěvy s aktivním časem kratším než STATS_MIN_MS:
  // data takové návštěvy se drží v paměti a odešlou se, až aktivní čas limit dosáhne.
  var STATS_TICK_MS = 5000;
  var STATS_IDLE_MS = 5 * 60000;
  var STATS_MAX_EVENTS = 30;
  var STATS_MIN_MS = 15000;
  var STATS_SKIP_PAGES = ['index.html', 'kvinta.html', 'sexta.html', 'septima.html', 'oktava.html', 'mereni.html'];
  var STATS_EVENT_RE = /^[a-z0-9-]{1,30}$/;

  var stats = null; // stav aktuální návštěvy (nová po návratu stránky z bfcache)

  function statsNewVisit() {
    var now = Date.now();
    stats = { id: newRid().slice(0, 16), start: now, lastTick: now, lastAct: now, sent: false,
              tabs: {}, events: [], records: {}, busy: false, active: 0 };
  }

  function statsOn() {
    if (!APPS_OK || !stats) return false;
    var user = getUser();
    if (user && user.role === 'admin') return false;
    if (document.documentElement.classList.contains('fz-blocked')) return false;
    var page = currentPage();
    return RE_LOCAL_PAGE.test(page) && page !== 'admin.html' && STATS_SKIP_PAGES.indexOf(page) < 0;
  }

  function statsVisitor() {
    var v = lsGet(K.visitor);
    if (!v || !/^[a-f0-9]{32}$/.test(v)) { v = newRid(); lsSet(K.visitor, v); }
    return v;
  }

  function statsDevice() {
    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    if (!coarse) return 'pc';
    return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'mobil';
  }

  // Stát (CZ…) a u Česka kraj (JM, ZL…) návštěvníka podle IP adresy. Zjišťuje je prohlížeč externí službou
  // ipwho.is (jen pole country_code a region; záložně api.country.is jen pro stát). Ukládá se jen kód státu
  // a kraje (ne IP, město ani souřadnice) v localStorage, služba se volá jen jednou za STATS_GEO_TTL.
  var STATS_GEO_URL = 'https://ipwho.is/?fields=success,country_code,region,region_code';
  var STATS_GEO_FALLBACK_URL = 'https://api.country.is/';
  var STATS_GEO_TTL = 14 * 24 * 3600 * 1000;
  var statsGeo = '', statsKraj = '', statsGeoStarted = false;

  // Název nebo kód regionu od služby -> kód českého kraje (ISO 3166-2:CZ, bez předpony), nebo ''.
  var KRAJE_RE = [
    ['MO', /moravsko-?\s?slez|moravian-?\s?silesia/], ['JM', /jihomorav|south moravia/], ['ZL', /zlin/],
    ['OL', /olomou/], ['PA', /pardubic/], ['KR', /hradec|kralovehrade/], ['LI', /liberec/],
    ['US', /ustec|usti/], ['KA', /karlovar|karlovy/], ['PL', /plzen/], ['JC', /jihocesk|south bohemia/],
    ['ST', /stredocesk|central bohemia/], ['VY', /vysocina|highlands/], ['PR', /prague|praha|prag\b/]
  ];
  var KRAJE_CODES = { MO:1, JM:1, ZL:1, OL:1, PA:1, KR:1, LI:1, US:1, KA:1, PL:1, JC:1, ST:1, VY:1, PR:1 };
  var KRAJE_NUM = { '10':'PR', '20':'ST', '31':'JC', '32':'PL', '41':'KA', '42':'US', '51':'LI', '52':'KR',
                    '53':'PA', '63':'VY', '64':'JM', '71':'OL', '72':'ZL', '80':'MO' };
  function statsKrajCode(region, code) {
    var n = String(region || '').toLowerCase();
    try { n = n.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    for (var i = 0; i < KRAJE_RE.length; i++) if (KRAJE_RE[i][1].test(n)) return KRAJE_RE[i][0];
    var c = String(code || '').toUpperCase().replace(/^CZ-/, '');
    if (KRAJE_CODES[c] === 1) return c;
    return KRAJE_NUM[c] || '';
  }

  function statsGeoSet(c, k) {
    if (!/^[A-Z]{2}$/.test(c)) return;
    statsGeo = c;
    statsKraj = c === 'CZ' && KRAJE_CODES[k] === 1 ? k : '';
    lsSet('fyzika-geo', JSON.stringify({ c: statsGeo, k: statsKraj, t: Date.now() }));
  }

  function statsGeoLoad() {
    try {
      var raw = lsGet('fyzika-geo'), o = raw ? JSON.parse(raw) : null;
      // Starší záznam bez kraje (jen stát) se u Česka načte znovu.
      if (o && /^[A-Z]{2}$/.test(o.c) && Date.now() - o.t < STATS_GEO_TTL && (o.c !== 'CZ' || typeof o.k === 'string')) {
        statsGeo = o.c; statsKraj = typeof o.k === 'string' && KRAJE_CODES[o.k] === 1 ? o.k : ''; return;
      }
      if (!window.fetch) return;
      var get = function (url) {
        var ctl = window.AbortController ? new AbortController() : null;
        if (ctl) setTimeout(function () { ctl.abort(); }, 5000);
        return fetch(url, { credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
          .then(function (r) { return r.json(); });
      };
      get(STATS_GEO_URL).then(function (j) {
        var c = j && j.success !== false && typeof j.country_code === 'string' ? j.country_code.toUpperCase() : '';
        if (!/^[A-Z]{2}$/.test(c)) throw new Error('geo');
        statsGeoSet(c, c === 'CZ' ? statsKrajCode(j.region, j.region_code) : '');
      }).catch(function () {
        return get(STATS_GEO_FALLBACK_URL).then(function (j) {
          statsGeoSet(j && typeof j.country === 'string' ? j.country.toUpperCase() : '', '');
        });
      }).catch(function () {});
    } catch (e) {}
  }

  function statsTab() {
    var b = document.querySelector('.toptab.on[data-tab]');
    var t = b ? b.getAttribute('data-tab') : '';
    return /^[a-z0-9-]{1,30}$/.test(t) ? t : '';
  }

  // Připočte čas od minulého tiku záložce, která je právě otevřená.
  function statsTick() {
    if (!stats) return;
    var now = Date.now();
    var dt = Math.min(now - stats.lastTick, STATS_TICK_MS * 2);
    stats.lastTick = now;
    if (document.visibilityState !== 'visible') return;
    if (!stats.busy && now - stats.lastAct > STATS_IDLE_MS) return;
    var tab = statsTab();
    stats.tabs[tab] = (stats.tabs[tab] || 0) + dt;
    stats.active += dt;
    if (!statsGeoStarted && statsOn()) { statsGeoStarted = true; statsGeoLoad(); }
  }

  function statsEvent(name, detail, value) {
    try {
      if (!stats) return;
      name = String(name || '');
      if (!STATS_EVENT_RE.test(name) || stats.events.length >= STATS_MAX_EVENTS) return;
      value = typeof value === 'number' && isFinite(value) ? Math.round(value) : null;
      stats.events.push({ e: name, x: String(detail === undefined || detail === null ? '' : detail).slice(0, 60),
                          h: value, z: statsTab(), t: Date.now() });
      stats.lastAct = Date.now();
    } catch (e) {}
  }

  // Z report(): dokončená hra je událost "hra"; nový rekord se hlásí jen jednou za návštěvu a disciplínu
  // (série roste s každou správnou odpovědí), s nejlepší hodnotou.
  function statsScore(discipline, score, attempt) {
    try {
      if (!stats) return;
      score = Math.trunc(Number(score));
      if (!isFinite(score)) return;
      discipline = String(discipline);
      if (attempt === true) { statsEvent('hra', discipline, score); return; }
      var rec = stats.records[discipline];
      if (rec) { rec.h = Math.max(rec.h, score); return; }
      statsEvent('rekord', discipline, score);
      rec = stats.events[stats.events.length - 1];
      if (rec && rec.e === 'rekord' && rec.x === discipline) stats.records[discipline] = rec;
    } catch (e) {}
  }

  function statsFlush() {
    try {
      if (!statsOn()) return;
      statsTick();
      // Krátká návštěva se zatím neposílá; data zůstávají v paměti a odejdou, jakmile aktivní čas dosáhne limitu.
      if (!stats.sent && stats.active < STATS_MIN_MS) return;
      var now = Date.now();
      var rows = [];
      Object.keys(stats.tabs).forEach(function (t) {
        var s = Math.round(stats.tabs[t] / 1000);
        if (s > 0) rows.push([t, s]);
      });
      // První hlášení návštěvy se pošle vždy (i s nulovým časem) — to je samotné zobrazení stránky.
      if (!stats.sent && !rows.length) rows.push([statsTab(), 0]);
      if (!rows.length && !stats.events.length) return;
      var body = {
        action: 'track', n: stats.id, v: statsVisitor(), d: statsDevice(), p: currentPage(), c: statsGeo, k: statsKraj,
        a: now - stats.start, r: rows,
        e: stats.events.map(function (ev) { return [ev.e, ev.x, ev.h, ev.z, now - ev.t]; })
      };
      var token = getToken();
      if (token && !FIREBASE) body.token = token; // token Firebase Apps Script nezná — návštěva je anonymní
      var payload = JSON.stringify(body);
      var sent = false;
      if (navigator.sendBeacon) {
        try { sent = navigator.sendBeacon(API_URL, new Blob([payload], { type: 'text/plain;charset=utf-8' })); } catch (e) {}
      }
      if (!sent) {
        fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload,
                         credentials: 'omit', keepalive: true }).catch(function () {});
      }
      stats.sent = true;
      stats.tabs = {};
      stats.events = [];
      stats.records = {};
    } catch (e) {}
  }

  function statsInit() {
    statsNewVisit();
    setInterval(statsTick, STATS_TICK_MS);
    var touch = function () { if (stats) stats.lastAct = Date.now(); };
    ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'].forEach(function (t) {
      window.addEventListener(t, touch, { passive: true, capture: true });
    });
    // Před přepnutím záložky (capture = dřív než obsluha stránky) se dosavadní čas připíše staré záložce.
    document.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('.toptab[data-tab]')) statsTick();
    }, true);
    document.addEventListener('visibilitychange', function () {
      if (!stats) return;
      if (document.visibilityState === 'hidden') statsFlush();
      else { stats.lastTick = Date.now(); stats.lastAct = Date.now(); }
    });
    window.addEventListener('pagehide', statsFlush);
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) statsNewVisit(); });
    window.addEventListener('beforeprint', function () { statsEvent('tisk'); });
  }

  // ---------- konfigurace stránek ("soft" skrývání) ----------

  function cachedPageConfig() {
    var c = lsJson(K.pages);
    return c && c.cfg && Array.isArray(c.cfg.pages) ? c.cfg : null;
  }

  // Uloží konfiguraci z odpovědi serveru (getPageConfig i getMyResults ji obsahují).
  function storePageConfig(res) {
    if (!res || !Array.isArray(res.pages)) return null;
    var cfg = { pages: res.pages, tabs: res.tabs || [], disciplines: res.disciplines || [] };
    lsSet(K.pages, JSON.stringify({ t: Date.now(), cfg: cfg }));
    return cfg;
  }

  function fetchPageConfig() {
    return api('getPageConfig').then(storePageConfig);
  }

  // Poslední známé výsledky přihlášeného uživatele — pro okamžité zobrazení na stránce účtu.
  // Ukládají se tam, kde je token (při "nezůstat přihlášen" jen do zavření prohlížeče).
  function cacheMyResults(user, results) {
    var v = JSON.stringify({ uid: user.id, t: Date.now(), results: results || [] });
    if (sessionIsTemporary()) ssSet(K.results, v); else lsSet(K.results, v);
  }
  function cachedMyResults() {
    var user = getUser();
    if (!user) return null;
    var c;
    try { c = JSON.parse(authGet(K.results) || 'null'); } catch (e) { c = null; }
    return c && c.uid === user.id && Array.isArray(c.results) ? c : null;
  }

  // Jeden dotaz: ověří přihlášení a vrátí uživatele, výsledky i konfiguraci stránek.
  function loadMyAccount() {
    return api('getMyResults').then(function (res) {
      if (res.user) setUser(res.user);
      var cfg = storePageConfig(res) || cachedPageConfig() || { pages: [], disciplines: [] };
      lastResults = res.results || [];
      if (res.user) cacheMyResults(res.user, lastResults);
      return { user: res.user, results: lastResults, cfg: cfg };
    });
  }

  function pageEntry(cfg, file) {
    if (!cfg) return null;
    for (var i = 0; i < cfg.pages.length; i++) if (cfg.pages[i].file === file) return cfg.pages[i];
    return null;
  }

  // Je stránka pro studenty skrytá? Rozcestník ročníku (PAGE_DIR: 'rozcestniky') se navíc
  // skryje i tehdy, když jsou skryté všechny jeho stránky (PAGE_DIR: název rozcestníku bez .html).
  // Stránka, kterou konfigurace nezná, se počítá jako viditelná.
  function pageHidden(cfg, file) {
    if (!cfg) return false;
    var e = pageEntry(cfg, file);
    if (e && !e.visible) return true;
    if (PAGE_DIR[file] !== 'rozcestniky') return false;
    var dir = file.replace(/\.html$/, ''), any = false;
    for (var k in PAGE_DIR) {
      if (!PAGE_DIR.hasOwnProperty(k) || PAGE_DIR[k] !== dir) continue;
      any = true;
      var ce = pageEntry(cfg, k);
      if (!ce || ce.visible) return false;
    }
    return any;
  }

  // Pozor: jde jen o pohodlí, ne o ochranu obsahu — HTML je veřejné.
  // Skrytá stránka se nenačte prázdná ani nepřesměruje: obsah se překryje oznámením
  // (setBlocked). Vrací true, když se stránka nemá dál zpracovávat.
  function gate(cfg) {
    var here = currentPage();
    var e = pageEntry(cfg, here);
    var user = getUser();
    if (user && user.role === 'admin') { setBlocked(false); return false; }
    if (pageHidden(cfg, here)) { setBlocked(true); return true; }
    setBlocked(false);
    if (e && e.requiresLogin && !user) {
      // Tady přesměrování dává smysl — po přihlášení se student vrátí zpět.
      location.replace(pageUrl('prihlaseni.html') + '?dalsi=' + encodeURIComponent(currentPage()));
      return true;
    }
    return false;
  }

  // Překryv přes celou stránku. Volá se i dřív, než existuje <body> (auth.js běží v <head>),
  // proto se obsah schová třídou na <html> hned a samotné oznámení se doplní, jakmile je kam.
  var blockScreen = null;

  function setBlocked(on) {
    var root = document.documentElement;
    if (!on) {
      if (!root.classList.contains('fz-blocked')) return;
      root.classList.remove('fz-blocked');
      if (blockScreen && blockScreen.parentNode) blockScreen.parentNode.removeChild(blockScreen);
      blockScreen = null;
      return;
    }
    if (root.classList.contains('fz-blocked')) return;
    root.classList.add('fz-blocked');
    if (document.body) renderBlocked();
    else document.addEventListener('DOMContentLoaded', renderBlocked);
  }

  function renderBlocked() {
    // Mezitím mohla dorazit čerstvá konfigurace a stránku zase odemknout.
    if (blockScreen || !document.body || !document.documentElement.classList.contains('fz-blocked')) return;
    blockScreen = el('div', { 'class': 'fz-block', role: 'alert' });
    var card = el('div', { 'class': 'fz-block-card' });
    card.appendChild(el('h1', null, 'Stránka není dostupná'));
    card.appendChild(el('p', null, 'Tuhle stránku vyučující dočasně skryl. Zkuste to prosím později.'));
    card.appendChild(el('a', { href: pageUrl('index.html') }, '← Zpět na rozcestník'));
    blockScreen.appendChild(card);
    document.body.appendChild(blockScreen);
  }

  function applyLinks(cfg) {
    if (!cfg || !document.body) return;
    var user = getUser();
    var isAdmin = !!(user && user.role === 'admin');
    var anchors = document.querySelectorAll('a[href]');
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      if (a.classList.contains('back-link') || a.closest('.fz-acct')) continue;
      // Odkazy na jiné stránky teď kvůli složkám mívají tvar "../kvinta/xyz.html" —
      // pro porovnání s konfigurací viditelnosti (klíčovanou bare názvem souboru)
      // stačí poslední část cesty, RE_LOCAL_PAGE tu jen ověří, že jde o skutečně
      // místní stránku, ne o kotvu/externí odkaz.
      var rawHref = (a.getAttribute('href') || '').split('#')[0].split('?')[0];
      var href = rawHref.split('/').pop() || '';
      if (!RE_LOCAL_PAGE.test(href)) continue;
      var hidden = pageHidden(cfg, href);
      a.classList.toggle('fz-hidden', hidden && !isAdmin);
      a.classList.toggle('fz-admin-hidden', hidden && isAdmin);
      if (hidden && isAdmin) a.setAttribute('title', 'Skryto pro studenty (vidíte jako admin)');
      else if (a.getAttribute('title') === 'Skryto pro studenty (vidíte jako admin)') a.removeAttribute('title');
    }
    // Karta, ve které jsou skryté všechny odkazy, se skryje celá (.card i .topic-card na rozcestnících).
    // Admin ji vidí dál, ale celou zesvětlenou a orámovanou čárkovaně, aby bylo jasné, že ji studenti nevidí.
    var cards = document.querySelectorAll('.card, .topic-card');
    for (var j = 0; j < cards.length; j++) {
      var links = cards[j].querySelectorAll('a.btn');
      if (!links.length) continue;
      var allHidden = true, allAdminHidden = true;
      for (var k = 0; k < links.length; k++) {
        if (!links[k].classList.contains('fz-hidden')) allHidden = false;
        if (!links[k].classList.contains('fz-admin-hidden')) allAdminHidden = false;
      }
      cards[j].classList.toggle('fz-hidden', allHidden);
      cards[j].classList.toggle('fz-admin-hidden', allAdminHidden);
      if (allAdminHidden) cards[j].setAttribute('title', 'Skryto pro studenty (vidíte jako admin)');
      else if (cards[j].getAttribute('title') === 'Skryto pro studenty (vidíte jako admin)') cards[j].removeAttribute('title');
    }
    // Kapitola (oddíl s kartami), ve které jsou skryté všechny karty, se skryje také.
    var chapters = document.querySelectorAll('section.chapter');
    for (var c = 0; c < chapters.length; c++) {
      var tc = chapters[c].querySelectorAll('.topic-card');
      if (!tc.length) continue;
      var allCardsHidden = true;
      for (var t = 0; t < tc.length; t++) if (!tc[t].classList.contains('fz-hidden')) allCardsHidden = false;
      chapters[c].classList.toggle('fz-hidden', allCardsHidden);
    }
  }

  // Skryté záložky (.toptab[data-tab]) aktuální stránky. Student je nevidí, admin je vidí přeškrtnuté.
  // Když je otevřená záložka, která se právě skryla, přepne se na první viditelnou.
  var ADMIN_TAB_TITLE = 'Skryto pro studenty (vidíte jako admin)';

  function tabEntry(cfg, tab) {
    var list = cfg && Array.isArray(cfg.tabs) ? cfg.tabs : [];
    var here = currentPage();
    for (var i = 0; i < list.length; i++) if (list[i].page === here && list[i].tab === tab) return list[i];
    return null;
  }

  function applyTabs(cfg) {
    if (!cfg || !document.body) return;
    var user = getUser();
    var isAdmin = !!(user && user.role === 'admin');
    var btns = document.querySelectorAll('.toptab[data-tab]');
    var openHidden = false, firstVisible = null;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var e = tabEntry(cfg, b.getAttribute('data-tab'));
      var hidden = !!(e && !e.visible);
      b.classList.toggle('fz-hidden', hidden && !isAdmin);
      b.classList.toggle('fz-admin-hidden', hidden && isAdmin);
      if (hidden && isAdmin) b.setAttribute('title', ADMIN_TAB_TITLE);
      else if (b.getAttribute('title') === ADMIN_TAB_TITLE) b.removeAttribute('title');
      if (hidden && !isAdmin) { if (b.classList.contains('on')) openHidden = true; }
      else if (!firstVisible && !b.disabled) firstVisible = b;
    }
    if (openHidden && firstVisible) firstVisible.click();
  }

  // Skrytou záložku nejde otevřít ani programově (např. odkazem „přejít na Trénink“ uvnitř stránky).
  document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest('.toptab.fz-hidden') : null;
    if (!b) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);

  // ---------- hlavička "přihlášen jako…" ----------

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function sep() { return el('span', { 'class': 'fz-sep', 'aria-hidden': 'true' }, '·'); }

  function renderBar() {
    if (!ENABLED || !document.body || document.body.hasAttribute('data-fz-nobar')) return;
    var wrap = document.querySelector('.wrap');
    if (!wrap) return;
    var bar = document.getElementById('fz-acct');
    if (!bar) {
      bar = el('div', { id: 'fz-acct', 'class': 'fz-acct' });
      wrap.insertBefore(bar, wrap.firstChild);
    }
    bar.textContent = '';
    var user = getUser();
    var here = currentPage();
    if (!user) {
      var loginHref = pageUrl('prihlaseni.html') + (RE_LOCAL_PAGE.test(here) && here !== 'prihlaseni.html' ? '?dalsi=' + encodeURIComponent(here) : '');
      bar.appendChild(el('a', { href: loginHref }, 'Přihlásit se'));
      return;
    }
    var who = el('a', { href: pageUrl('prihlaseni.html'), 'class': 'fz-user', title: 'Můj účet' });
    var dot = el('span', { 'class': 'fz-dot' + (netStatus === 'ok' ? ' ok' : netStatus === 'offline' ? ' offline' : '') });
    dot.title = netStatus === 'offline'
      ? 'Server je nedostupný — výsledky se zatím ukládají jen v tomto prohlížeči.'
      : 'Výsledky se ukládají do cloudu.';
    who.appendChild(dot);
    who.appendChild(document.createTextNode((user.name || user.username) + (user.className ? ' (' + user.className + ')' : '')));
    bar.appendChild(who);
    if (user.mustChangePassword) {
      bar.appendChild(sep());
      bar.appendChild(el('a', { href: pageUrl('prihlaseni.html') + '?zmena=1', 'class': 'fz-warn' }, 'Změňte heslo'));
    }
    if (user.role === 'admin') {
      bar.appendChild(sep());
      bar.appendChild(el('a', { href: pageUrl('admin.html') }, 'Administrace'));
    }
    bar.appendChild(sep());
    var out = el('button', { type: 'button' }, 'Odhlásit');
    out.addEventListener('click', function () {
      out.disabled = true;
      logout().then(function () {
        if (here === 'admin.html') location.href = pageUrl('index.html');
        else location.reload();
      });
    });
    bar.appendChild(out);
  }

  // Na skrytou stránku se od této verze nepřesměrovává; zůstává kvůli starším odkazům
  // a otevřeným kartám, které na index.html?skryto=1 ještě míří.
  function showHiddenNotice() {
    if (!/[?&]skryto=1\b/.test(location.search)) return;
    var wrap = document.querySelector('.wrap');
    if (!wrap) return;
    var n = el('div', { 'class': 'fz-notice', role: 'status' }, 'Stránka, kterou jste chtěli otevřít, teď není dostupná.');
    var bar = document.getElementById('fz-acct');
    wrap.insertBefore(n, bar ? bar.nextSibling : wrap.firstChild);
  }

  function injectCss() {
    var css =
      '.fz-acct{float:right;display:flex;align-items:center;flex-wrap:wrap;justify-content:flex-end;gap:2px 8px;' +
      'margin:0 0 8px 16px;font-family:"IBM Plex Sans",system-ui,sans-serif;font-size:0.8rem;line-height:1.45;color:var(--ink-soft,#5b7080);}' +
      '.fz-acct a,.fz-acct button{font:inherit;font-weight:500;color:var(--ink-soft,#5b7080);background:none;border:0;padding:0;margin:0;cursor:pointer;text-decoration:none;}' +
      '.fz-acct a:hover,.fz-acct button:hover{color:var(--accent,#1e5fa8);}' +
      '.fz-acct a:focus-visible,.fz-acct button:focus-visible{outline:2px solid var(--focus,#c9581f);outline-offset:2px;border-radius:3px;}' +
      '.fz-acct .fz-user{color:var(--ink,#1c2b3a);font-weight:600;display:inline-flex;align-items:center;}' +
      '.fz-acct .fz-warn{color:var(--danger,#b3392b);font-weight:600;}' +
      '.fz-sep{opacity:.45;}' +
      '.fz-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:7px;background:var(--ink-soft,#5b7080);opacity:.45;}' +
      '.fz-dot.ok{background:var(--success,#1f7a5c);opacity:1;}' +
      '.fz-dot.offline{background:var(--danger,#b3392b);opacity:1;}' +
      '.fz-hidden{display:none !important;}' +
      '.fz-admin-hidden{opacity:.55;outline:1px dashed var(--ink-soft,#5b7080);outline-offset:2px;}' +
      '.fz-admin-hidden .fz-admin-hidden{opacity:1;outline:0;}' +
      '.fz-blocked body > *:not(.fz-block){display:none !important;}' +
      '.fz-block{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
      'padding:24px 16px;background:var(--paper,#eef2f6);z-index:2147483647;overflow:auto;}' +
      '.fz-block-card{max-width:440px;width:100%;box-sizing:border-box;text-align:center;' +
      'background:var(--surface,#fff);border:1px solid var(--line,rgba(28,43,58,0.12));border-radius:14px;padding:32px 28px;' +
      'font-family:"IBM Plex Sans",system-ui,sans-serif;color:var(--ink,#1c2b3a);}' +
      '.fz-block-card h1{margin:0 0 10px;font-family:"IBM Plex Sans",sans-serif;font-weight:800;' +
      'font-size:1.9rem;letter-spacing:0.02em;line-height:1.1;}' +
      '.fz-block-card p{margin:0 0 20px;font-size:0.95rem;line-height:1.5;color:var(--ink-soft,#5b7080);}' +
      '.fz-block-card a{display:inline-block;font-size:0.9rem;font-weight:600;color:var(--accent,#1e5fa8);text-decoration:none;}' +
      '.fz-block-card a:hover{text-decoration:underline;}' +
      '.fz-block-card a:focus-visible{outline:2px solid var(--focus,#c9581f);outline-offset:3px;border-radius:4px;}' +
      '.fz-notice{clear:both;background:var(--surface-2,#dbe4ee);border-left:4px solid var(--focus,#c9581f);border-radius:8px;' +
      'padding:12px 14px;margin:0 0 14px;font-size:0.88rem;color:var(--ink,#1c2b3a);}' +
      '@media (max-width:560px){.fz-acct{float:none;margin:0 0 10px;}}';
    var s = document.createElement('style');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  // ---------- veřejné rozhraní ----------

  window.FyzikaAuth = {
    enabled: ENABLED,
    backend: BACKEND,
    firebase: FIREBASE,
    loginGoogle: loginGoogle,
    preloadLogin: preloadLogin,
    updateProfile: updateProfile,
    legacyLogin: legacyLogin,
    legacyApi: legacyApi,
    hasLegacyLogin: function () { return !!ssGet(K.legacy); },
    api: api,
    getUser: getUser,
    isLoggedIn: function () { return !!getUser(); },
    login: login,
    registerStart: registerStart,
    getRocnik: getRocnik,
    setRocnik: setRocnik,
    ulozRocnik: ulozRocnik,
    rocnikNazev: function (r) { return ROCNIKY[r - 1] || ''; },
    rocniky: ROCNIKY.slice(),
    registerFinish: registerFinish,
    resetStart: resetStart,
    resetFinish: resetFinish,
    logout: logout,
    changePassword: changePassword,
    refreshMe: refreshMe,
    deleteMyAccount: deleteMyAccount,
    fetchPageConfig: fetchPageConfig,
    cachedPageConfig: cachedPageConfig,
    getLastResults: function () { return lastResults; },
    loadMyAccount: loadMyAccount,
    cachedMyResults: cachedMyResults,
    onChange: function (fn) { listeners.push(fn); },
    currentPage: currentPage,
    isLocalPage: function (p) { return RE_LOCAL_PAGE.test(String(p || '')); },
    pageUrl: pageUrl,
    pageDir: PAGE_DIR
  };

  window.FyzikaScores = {
    report: report,
    sync: sync,
    syncAll: syncAll,
    pages: Object.keys(SCORE_MAP),
    map: SCORE_MAP
  };

  // Pro stránky: FyzikaStats.event('video', 'prehrani') zaznamená událost; setBusy(true) počítá
  // aktivní čas i bez pohybu myši (např. během přehrávání videa), setBusy(false) to vypne.
  window.FyzikaStats = {
    event: statsEvent,
    setBusy: function (on) { if (stats) { statsTick(); stats.busy = !!on; stats.lastAct = Date.now(); } }
  };

  // ---------- start ----------

  injectCss();
  if (!ENABLED) return;
  statsInit();
  if (FIREBASE && getUser()) setTimeout(startPending, 1500);

  // Herní režim (XP, úrovně, hvězdičky, Atomík) — samostatná vrstva navíc, jen pro přihlášené.
  // Načítá se odsud, aby ho dostala každá stránka s přihlášením bez úprav jejího HTML.
  if (SITE_ROOT) {
    var hraJs = document.createElement('script');
    hraJs.src = SITE_ROOT + 'spolecne/hra.js';
    hraJs.async = true;
    (document.head || document.documentElement).appendChild(hraJs);
  }

  // Okamžitě podle uložené konfigurace (bez čekání na síť), pak znovu podle čerstvé.
  // Zablokovaná stránka se nesmí zastavit tady: uložená konfigurace může být stará
  // a čerstvá ji zase odemkne, jakmile vyučující stránku znovu zpřístupní.
  var blocked = gate(cachedPageConfig());

  function start() {
    renderBar();
    showHiddenNotice();

    var applyFresh = function () {
      var cfg = cachedPageConfig();
      if (!cfg) return;
      blocked = gate(cfg);
      if (!blocked) { applyLinks(cfg); applyTabs(cfg); }
    };

    if (blocked) {
      fetchPageConfig().then(applyFresh).catch(function () {});
      return;
    }
    applyLinks(cachedPageConfig());
    applyTabs(cachedPageConfig());

    // Stránky s vlastním načítáním (účet, administrace) si dotazy řídí samy — zbytečně je nezdvojovat.
    if (document.body && document.body.hasAttribute('data-fz-manual')) return;
    var here = currentPage();
    var user = getUser();
    if (user && !user.mustChangePassword && SCORE_MAP[here]) {
      // Přihlášený na stránce apletu: jeden dotaz vrátí výsledky i konfiguraci stránek.
      // Hned po přihlášení (výsledky z odpovědi serveru jsou čerstvé) se dotaz vůbec neposílá.
      var fresh = cachedMyResults();
      if (fresh && Date.now() - fresh.t < FRESH_RESULTS_MS) {
        sync([here], fresh.results).then(applyFresh, function () {});
        return;
      }
      sync([here]).then(applyFresh, function () {
        fetchPageConfig().then(applyFresh).catch(function () {});
      });
      return;
    }
    fetchPageConfig().then(applyFresh).catch(function () {});
    if (getToken()) refreshMe().then(applyFresh).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
