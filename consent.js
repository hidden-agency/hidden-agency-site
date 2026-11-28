/* ==========================================================
   Hidden Agency — Gestion du consentement cookies (RGPD / CNIL)
   ----------------------------------------------------------
   - Bandeau affiché tant qu'aucun choix n'est enregistré.
   - « Tout accepter » et « Tout refuser » : même niveau, même style.
   - Choix conservé 6 mois, puis redemandé.
   - Aucun traceur ne se charge sans accord : chaque script tiers
     doit être déclaré ainsi dans le HTML :
       <script type="text/plain" data-consent="analytics" data-src="https://…"></script>
       <script type="text/plain" data-consent="marketing"> …code inline… </script>
   - API : window.HAConsent.open() / .get() / .has('analytics')
     + événement document « ha:consent » à chaque changement.
   ========================================================== */
(function () {
  'use strict';

  var KEY = 'ha_consent';
  var VERSION = 1;                       // incrémenter si les finalités changent → redemande le consentement
  var MAX_AGE = 1000 * 60 * 60 * 24 * 182; // ~6 mois
  var POLICY_URL = 'confidentialite.html#cookies';

  var CATEGORIES = [
    {
      id: 'necessary',
      label: 'Strictement nécessaires',
      desc: 'Indispensables au fonctionnement du site et à la mémorisation de ton choix sur les cookies. Ils ne peuvent pas être désactivés.',
      locked: true
    },
    {
      id: 'analytics',
      label: "Mesure d'audience",
      desc: 'Nous aident à comprendre comment le site est utilisé (pages vues, parcours) pour l’améliorer. Exemple : Google Analytics.'
    },
    {
      id: 'marketing',
      label: 'Publicité et réseaux sociaux',
      desc: 'Permettent de mesurer l’efficacité de nos campagnes et de te proposer des publicités pertinentes sur d’autres sites. Exemples : Meta (Facebook, Instagram), LinkedIn, Google Ads.'
    }
  ];

  // Cookies à effacer si l'utilisateur retire son consentement
  var COOKIE_PREFIXES = {
    analytics: ['_ga', '_gid', '_gat'],
    marketing: ['_fbp', '_fbc', '_gcl', 'li_', 'lidc', 'bcookie']
  };

  /* ---------- Stockage ---------- */
  function read() {
    try {
      var data = JSON.parse(localStorage.getItem(KEY));
      if (!data || data.v !== VERSION || Date.now() - data.ts > MAX_AGE) return null;
      return data;
    } catch (e) { return null; }
  }

  function write(choices) {
    var previous = read();
    var data = { v: VERSION, ts: Date.now(), analytics: !!choices.analytics, marketing: !!choices.marketing };
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* navigation privée stricte */ }
    state = data;

    var revoked = previous && ((previous.analytics && !data.analytics) || (previous.marketing && !data.marketing));
    if (revoked) {
      ['analytics', 'marketing'].forEach(function (c) { if (previous[c] && !data[c]) clearCookies(c); });
      location.reload(); // décharge proprement les scripts déjà exécutés
      return;
    }
    activateScripts();
    document.dispatchEvent(new CustomEvent('ha:consent', { detail: data }));
  }

  function clearCookies(category) {
    var prefixes = COOKIE_PREFIXES[category] || [];
    var host = location.hostname.replace(/^www\./, '');
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!prefixes.some(function (p) { return name.indexOf(p) === 0; })) return;
      ['', '; domain=' + host, '; domain=.' + host].forEach(function (d) {
        document.cookie = name + '=; Max-Age=0; path=/' + d;
      });
    });
  }

  /* ---------- Activation des scripts bloqués ---------- */
  function activateScripts() {
    if (!state) return;
    var blocked = document.querySelectorAll('script[type="text/plain"][data-consent]');
    Array.prototype.forEach.call(blocked, function (old) {
      if (!state[old.getAttribute('data-consent')]) return;
      var s = document.createElement('script');
      Array.prototype.forEach.call(old.attributes, function (a) {
        if (a.name !== 'type' && a.name !== 'data-src') s.setAttribute(a.name, a.value);
      });
      if (old.dataset.src) s.src = old.dataset.src; else s.text = old.text;
      old.parentNode.replaceChild(s, old);
    });
  }

  /* ---------- Interface ---------- */
  var state = read();
  var banner, modal, lastFocus;

  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  }

  function buildBanner() {
    banner = el(
      '<section class="cc-banner" role="dialog" aria-modal="false" aria-labelledby="cc-title" aria-describedby="cc-desc" hidden>' +
        '<div>' +
          '<h2 class="cc-title" id="cc-title">Ton choix, tes données</h2>' +
          '<p class="cc-text" id="cc-desc">Nous utilisons des cookies et traceurs pour faire fonctionner le site et, avec ton accord, mesurer son audience et l’efficacité de nos publicités. Tu peux changer d’avis à tout moment en bas de page.' +
          '<a href="' + POLICY_URL + '">En savoir plus</a></p>' +
        '</div>' +
        '<div class="cc-actions">' +
          '<button type="button" class="cc-link" data-cc="customize" aria-haspopup="dialog">Personnaliser</button>' +
          '<button type="button" class="cc-btn" data-cc="reject">Tout refuser</button>' +
          '<button type="button" class="cc-btn" data-cc="accept">Tout accepter</button>' +
        '</div>' +
      '</section>'
    );
    banner.addEventListener('click', onAction);
    document.body.insertBefore(banner, document.body.firstChild); // premier élément atteint au clavier
  }

  function buildModal() {
    var cats = CATEGORIES.map(function (c) {
      var control = c.locked
        ? '<span class="cc-badge">Toujours actifs</span>'
        : '<label class="cc-switch">' +
            '<input type="checkbox" role="switch" data-cat="' + c.id + '" aria-labelledby="cc-l-' + c.id + '" aria-describedby="cc-d-' + c.id + '">' +
            '<span class="cc-track" aria-hidden="true"></span>' +
            '<span class="cc-state" aria-hidden="true">Refusé</span>' +
          '</label>';
      return '<div class="cc-cat">' +
        '<div class="cc-cat-row"><h3 id="cc-l-' + c.id + '">' + c.label + '</h3>' + control + '</div>' +
        '<p id="cc-d-' + c.id + '">' + c.desc + '</p>' +
      '</div>';
    }).join('');

    modal = el(
      '<dialog class="cc-modal" aria-labelledby="cc-m-title" aria-describedby="cc-m-desc">' +
        '<div class="cc-modal-head">' +
          '<h2 id="cc-m-title">Paramètres des cookies</h2>' +
          '<button type="button" class="cc-close" data-cc="close" aria-label="Fermer les paramètres sans enregistrer">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="cc-modal-body">' +
          '<p id="cc-m-desc">Active ou désactive chaque catégorie. Par défaut, tout est désactivé sauf l’indispensable. <a href="' + POLICY_URL + '">Politique de confidentialité</a></p>' +
          cats +
        '</div>' +
        '<div class="cc-modal-foot">' +
          '<button type="button" class="cc-btn" data-cc="reject">Tout refuser</button>' +
          '<button type="button" class="cc-btn" data-cc="accept">Tout accepter</button>' +
          '<button type="button" class="cc-btn cc-btn-save" data-cc="save">Enregistrer mes choix</button>' +
        '</div>' +
      '</dialog>'
    );
    modal.addEventListener('click', onAction);
    modal.addEventListener('change', function (e) {
      if (e.target.matches('input[data-cat]')) syncLabel(e.target);
    });
    modal.addEventListener('close', function () {
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
    });
    document.body.appendChild(modal);
  }

  function syncLabel(input) {
    input.parentNode.querySelector('.cc-state').textContent = input.checked ? 'Accepté' : 'Refusé';
  }

  function showBanner() {
    if (!banner) buildBanner();
    banner.hidden = false;
    document.body.classList.add('cc-open');
  }

  function hideBanner() {
    if (banner) banner.hidden = true;
    document.body.classList.remove('cc-open');
  }

  function openModal() {
    if (!modal) buildModal();
    lastFocus = document.activeElement;
    modal.querySelectorAll('input[data-cat]').forEach(function (input) {
      input.checked = !!(state && state[input.dataset.cat]);
      syncLabel(input);
    });
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
    var first = modal.querySelector('input[data-cat]');
    if (first) first.focus();
  }

  function closeModal() {
    if (!modal) return;
    if (typeof modal.close === 'function' && modal.open) modal.close();
    else modal.removeAttribute('open');
  }

  function decide(choices) {
    closeModal();
    hideBanner();
    write(choices);
    // Après un choix depuis le bandeau, on rend le focus au contenu
    if (!lastFocus || !document.contains(lastFocus) || (banner && banner.contains(lastFocus))) {
      var main = document.querySelector('main');
      if (main) { main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); }
    }
  }

  function onAction(e) {
    var btn = e.target.closest('[data-cc]');
    if (!btn) return;
    var action = btn.getAttribute('data-cc');
    if (action === 'accept') decide({ analytics: true, marketing: true });
    else if (action === 'reject') decide({ analytics: false, marketing: false });
    else if (action === 'customize') openModal();
    else if (action === 'close') closeModal();
    else if (action === 'save') {
      var c = {};
      modal.querySelectorAll('input[data-cat]').forEach(function (i) { c[i.dataset.cat] = i.checked; });
      decide(c);
    }
  }

  function init() {
    // Liens « Gérer les cookies » (footer, page confidentialité…)
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-cc-open]')) { e.preventDefault(); openModal(); }
    });
    if (state) activateScripts();
    else showBanner();
  }

  window.HAConsent = {
    open: function () { openModal(); },
    get: function () { return state; },
    has: function (cat) { return cat === 'necessary' || !!(state && state[cat]); },
    reset: function () { try { localStorage.removeItem(KEY); } catch (e) {} state = null; showBanner(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
