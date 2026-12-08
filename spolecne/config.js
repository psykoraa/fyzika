/*
 * Veřejná konfigurace webu. NEPATŘÍ SEM ŽÁDNÉ TAJEMSTVÍ — tento soubor si může přečíst kdokoli.
 *
 * BACKEND: kam se přihlašuje a kam se ukládají výsledky.
 *   'apps-script' — původní server Google Apps Script (vlastní hesla, registrace kódem z e-mailu),
 *   'firebase'    — přihlášení školním Google účtem, data ve Firestore (projekt FIREBASE níže).
 *   Vyzkoušet Firebase jde i bez změny tohoto souboru: otevřete libovolnou stránku webu
 *   s ?backend=firebase na konci adresy (zpět ?backend=apps-script). Platí jen v tom prohlížeči.
 *
 * API_URL: adresa nasazené webové aplikace Google Apps Script (končí na /exec).
 *   Používá se pro backend 'apps-script' a vždy pro statistiky návštěv.
 *
 * FIREBASE: konfigurace webové aplikace z konzole Firebase (je veřejná; data chrání
 *   pravidla databáze v souboru firestore.rules).
 *
 * SKOLNI_DOMENA: přihlásit se smí jen účty s e-mailem …@SKOLNI_DOMENA. Stejná doména
 *   musí být i ve firestore.rules (funkce school()).
 */
window.FYZIKA_CONFIG = {
  BACKEND: 'apps-script',
  API_URL: 'https://script.google.com/macros/s/AKfycbxyMBHYc127BaMt1oIxCsidyhrKtMNV8sNJBH-dmYyyZn1Wt1Z12cAwL-IWHAQmHfJJnQ/exec',
  SKOLNI_DOMENA: 'gym-kt.cz',
  FIREBASE: {
    apiKey: 'AIzaSyDcPiZo-UCxSarBVvn1HeZR5_-0r7g3ZDs',
    authDomain: 'fyzika-gym.firebaseapp.com',
    projectId: 'fyzika-gym',
    storageBucket: 'fyzika-gym.firebasestorage.app',
    messagingSenderId: '737340455993',
    appId: '1:737340455993:web:318040d59449a3e363a1e8'
  }
};
