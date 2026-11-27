// Ryan Stephens — portfolio 2027
// No libraries, no tracking. Three small jobs:
// 1. Reveal sections as you scroll.
// 2. Filter the project list.
// 3. "Pick your problem" chooser jumps to the right card.
// 4. Mobile menu + footer year.
(function () {
  'use strict';

  // Footer year
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // Scroll reveal
  var revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach(function (el) { observer.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  // Project filters
  var filterBtns = document.querySelectorAll('.filter-btn');
  var projects = document.querySelectorAll('.project');
  filterBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var filter = btn.getAttribute('data-filter');
      filterBtns.forEach(function (b) {
        var active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      projects.forEach(function (project) {
        var cats = (project.getAttribute('data-category') || '').split(' ');
        var show = filter === 'all' || cats.indexOf(filter) !== -1;
        project.classList.toggle('is-hidden', !show);
        if (show) project.classList.add('is-visible');
      });
    });
  });

  // "Pick your problem" chooser
  var hint = document.getElementById('chooser-hint');
  var messages = {
    'card-hire': 'Hiring? Start with the “Hire me” card — it’s the first one below.',
    'card-consult': 'Automation? The “Consult with me” card is the one you want.',
    'card-tutor': 'Learning? Jump to the “Learn with me” card.',
    'card-tech': 'Something broken? The “Tech help” card is for you.'
  };
  document.querySelectorAll('.chooser-buttons button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var targetId = btn.getAttribute('data-target');
      var card = document.getElementById(targetId);
      if (!card) return;
      document.querySelectorAll('.chooser-buttons button').forEach(function (b) {
        b.classList.remove('is-picked');
      });
      btn.classList.add('is-picked');
      document.querySelectorAll('.card').forEach(function (c) {
        c.classList.remove('is-highlight');
      });
      card.classList.add('is-highlight');
      if (hint) hint.textContent = messages[targetId] || '';
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.setAttribute('tabindex', '-1');
      card.focus({ preventScroll: true });
    });
  });

  // Mobile menu
  var toggle = document.querySelector('.nav-toggle');
  var links = document.getElementById('nav-links');
  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
    links.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        links.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }
})();
