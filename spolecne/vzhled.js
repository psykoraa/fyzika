/*
 * Fyzika — volba vzhledu (světlý / tmavý).
 *
 * Vkládá se do <head> každé stránky co nejdřív (hned za <title>), aby se stránka
 * vykreslila rovnou ve správném vzhledu a „neproblikla“:
 *   <script src="../spolecne/vzhled.js"></script>
 *
 * - Při první návštěvě se vzhled řídí nastavením zařízení (prefers-color-scheme).
 * - Tlačítko vpravo nahoře přepíná světlý ↔ tmavý; volba se uloží v tomto prohlížeči
 *   (localStorage) a platí pro všechny stránky webu i po zavření prohlížeče.
 * - Dokud uživatel nic nezvolil, stránka sleduje změnu režimu zařízení i za běhu.
 * - Barvy samotné jsou ve spolecne/vzhled.css (atribut data-vzhled na <html>).
 */
(function () {
  'use strict';
  var KEY = 'fyzika-vzhled';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try { var v = localStorage.getItem(KEY); return v === 'tmavy' || v === 'svetly' ? v : null; }
    catch (e) { return null; }
  }
  function system() { return mq && mq.matches ? 'tmavy' : 'svetly'; }
  function current() { return root.getAttribute('data-vzhled') === 'tmavy' ? 'tmavy' : 'svetly'; }

  function apply(v) {
    root.setAttribute('data-vzhled', v);
    updateButton();
    try { document.dispatchEvent(new CustomEvent('fyzika-vzhled', { detail: v })); } catch (e) {}
  }

  apply(stored() || system());

  function onSystemChange() { if (!stored()) apply(system()); }
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onSystemChange);
    else if (mq.addListener) mq.addListener(onSystemChange);
  }
  // Změna v jiné záložce téhož webu se projeví i tady.
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(stored() || system()); });

  var btn = null;
  var ICON_MOON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7z" fill="currentColor"/></svg>';
  var ICON_SUN = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.2" fill="currentColor"/>' +
    '<g stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3 3l1.1 1.1M11.9 11.9L13 13M3 13l1.1-1.1M11.9 4.1L13 3"/></g></svg>';

  function updateButton() {
    if (!btn) return;
    var dark = current() === 'tmavy';
    btn.innerHTML = (dark ? ICON_SUN : ICON_MOON) + '<span>' + (dark ? 'Světlý' : 'Tmavý') + '</span>';
    btn.setAttribute('aria-label', dark ? 'Přepnout na světlý vzhled' : 'Přepnout na tmavý vzhled');
    btn.title = btn.getAttribute('aria-label');
  }

  function insertButton() {
    if (btn || !document.body) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vzhled-btn';
    btn.addEventListener('click', function () {
      var v = current() === 'tmavy' ? 'svetly' : 'tmavy';
      try { localStorage.setItem(KEY, v); } catch (e) {}
      apply(v);
    });
    var host = document.querySelector('.wrap') || document.body;
    host.insertBefore(btn, host.firstChild);
    updateButton();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', insertButton);
  else insertButton();

  window.FyzikaVzhled = { get: current, set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} apply(v); } };
})();
