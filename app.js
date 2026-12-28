(() => {
  'use strict';
  const KEY = 'drivediet.workspace.v1';
  const CAPACITY = 15 * 1024 ** 3;
  const LARGE_LIMIT = 100 * 1024 ** 2;
  const OLD_LIMIT_DAYS = 180;
  const colors = { Documents: '#6d83ef', Images: '#e98a7b', Videos: '#9b83eb', Audio: '#59bd96', Other: '#b6bfce' };
  const extMap = {
    doc: 'Documents', docx: 'Documents', pdf: 'Documents', txt: 'Documents', rtf: 'Documents', xls: 'Documents', xlsx: 'Documents', ppt: 'Documents', pptx: 'Documents', csv: 'Documents', md: 'Documents',
    jpg: 'Images', jpeg: 'Images', png: 'Images', gif: 'Images', webp: 'Images', heic: 'Images', svg: 'Images', raw: 'Images', psd: 'Images',
    mp4: 'Videos', mov: 'Videos', avi: 'Videos', mkv: 'Videos', webm: 'Videos', m4v: 'Videos',
    mp3: 'Audio', wav: 'Audio', m4a: 'Audio', flac: 'Audio', aac: 'Audio', ogg: 'Audio'
  };
  const typeMeta = { Documents: { icon: 'D', cls: 'doc' }, Images: { icon: '▧', cls: 'image' }, Videos: { icon: '▶', cls: 'video' }, Audio: { icon: '♫', cls: 'audio' }, Other: { icon: '•', cls: 'other' } };
  const day = 86400000;
  const daysAgo = n => Date.now() - n * day;
  const sampleFiles = [
    ['Capstone_Proposal_Final.docx', 2.4e6, 12, 'Documents', 'capstone-final'],
    ['Capstone_Proposal_Final_copy.docx', 2.4e6, 18, 'Documents', 'capstone-final'],
    ['KL_University_Notes.pdf', 8.6e6, 4, 'Documents'],
    ['Research_References.xlsx', 5.2e6, 37, 'Documents'],
    ['Semester_4_Presentation.pptx', 19.8e6, 48, 'Documents'],
    ['Internship_Certificate.pdf', 1.1e6, 93, 'Documents'],
    ['DriveDiet_UI_Exploration.fig', 28.4e6, 8, 'Other'],
    ['Campus_Club_Poster.psd', 146e6, 125, 'Images'],
    ['Campus_Club_Poster_old.psd', 146e6, 312, 'Images', 'poster-old'],
    ['Campus_Club_Poster_backup.psd', 146e6, 302, 'Images', 'poster-old'],
    ['Monsoon_Campus_01.jpg', 12.7e6, 21, 'Images'],
    ['Monsoon_Campus_02.jpg', 8.9e6, 22, 'Images'],
    ['Monsoon_Campus_02_copy.jpg', 8.9e6, 22, 'Images', 'campus-photo'],
    ['Design_Assets_Archive.zip', 708e6, 221, 'Other'],
    ['DriveDiet_Demo_Walkthrough.mp4', 486e6, 31, 'Videos'],
    ['Recorded_Lectures_Sem4.mp4', 1.42e9, 207, 'Videos'],
    ['Trip_Raw_Footage.mov', 1.86e9, 266, 'Videos'],
    ['Trip_Raw_Footage_backup.mov', 1.86e9, 266, 'Videos', 'trip-footage'],
    ['Podcast_Interview_Final.wav', 92e6, 73, 'Audio'],
    ['Podcast_Interview_Raw.wav', 318e6, 254, 'Audio'],
    ['Phone_Backup_2024.zip', 1.13e9, 410, 'Other'],
    ['Screenshots_Archive.zip', 274e6, 188, 'Other']
  ].map(([name, size, age, type, fingerprint], i) => ({
    id: `sample-${i + 1}`, name, size, modified: daysAgo(age), type,
    fingerprint: fingerprint || `sample-unique-${i + 1}`, source: 'sample', addedAt: daysAgo(Math.min(age, i + 2))
  }));

  const els = Object.fromEntries(['page-title','page-subtitle','breadcrumb-current','overview-grid','suggestions-section','recent-section','list-view','suggestion-grid','recent-table','main-table','file-count-center','category-donut','category-legend','used-storage','total-storage','usage-percent','storage-fill','used-foot','free-foot','storage-message','duplicate-nav-count','suggestion-caption','list-footnote','search-input','sort-select','review-selected','file-picker','folder-picker','toast','review-modal','review-list','review-count','review-size','confirm-cleanup','modal-copy'].map(id => [id, document.getElementById(id)]));
  let files = loadFiles();
  let view = 'dashboard';
  let selected = new Set();
  let modalItems = [];
  let toastTimer;

  function loadFiles() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return structuredClone(sampleFiles);
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : structuredClone(sampleFiles);
    } catch { return structuredClone(sampleFiles); }
  }
  function saveFiles() {
    try { localStorage.setItem(KEY, JSON.stringify(files)); }
    catch { showToast('This browser could not save the workspace.'); }
  }
  function bytes(value) {
    if (!value) return '0 B';
    const units = ['B','KB','MB','GB','TB'];
    const power = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    const amount = value / (1024 ** power);
    return `${amount >= 100 ? amount.toFixed(0) : amount >= 10 ? amount.toFixed(1) : amount.toFixed(2).replace(/\.00$/, '')} ${units[power]}`;
  }
  function shortBytes(value) {
    const gb = value / 1024 ** 3;
    return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 0 : 1)} GB` : `${Math.round(value / 1024 ** 2)} MB`;
  }
  function dateLabel(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function fileType(name) {
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    return extMap[ext] || 'Other';
  }
  function isOld(file) { return Date.now() - Number(file.modified || 0) > OLD_LIMIT_DAYS * day; }
  function duplicateGroups() {
    const map = new Map();
    for (const file of files) {
      if (!file.fingerprint) continue;
      if (!map.has(file.fingerprint)) map.set(file.fingerprint, []);
      map.get(file.fingerprint).push(file);
    }
    return [...map.values()].filter(group => group.length > 1);
  }
  function duplicateCopies() {
    return duplicateGroups().flatMap(group => group.slice().sort((a,b) => Number(a.modified) - Number(b.modified)).slice(1));
  }
  function ageText(file) {
    const age = Math.floor((Date.now() - Number(file.modified || Date.now())) / day);
    if (age < 1) return 'Today';
    if (age === 1) return 'Yesterday';
    if (age < 30) return `${age} days ago`;
    if (age < 365) return `${Math.floor(age / 30)} months ago`;
    return `${Math.floor(age / 365)} years ago`;
  }
  function sortFiles(list) {
    const mode = els['sort-select']?.value || 'name';
    return list.slice().sort((a,b) => {
      if (mode === 'size-desc') return b.size - a.size;
      if (mode === 'size-asc') return a.size - b.size;
      if (mode === 'date-desc') return b.modified - a.modified;
      if (mode === 'date-asc') return a.modified - b.modified;
      return a.name.localeCompare(b.name);
    });
  }
  function tableHTML(list, withSelection = false) {
    if (!list.length) return `<div class="empty-state"><strong>Nothing to see here.</strong>There are no matching files in this view right now.${view === 'all' ? '' : '<br>Try another section or add files to your workspace.'}</div>`;
    const rows = list.map(file => {
      const meta = typeMeta[file.type] || typeMeta.Other;
      const checkbox = withSelection ? `<input class="row-check" type="checkbox" aria-label="Select ${escapeHTML(file.name)}" data-select-id="${escapeHTML(file.id)}" ${selected.has(file.id) ? 'checked' : ''}>` : '';
      return `<div class="file-row"><div class="file-name-cell">${checkbox}<span class="file-type-icon ${meta.cls}">${meta.icon}</span><span class="file-name" title="${escapeHTML(file.name)}">${escapeHTML(file.name)}</span></div><span class="file-type">${file.type}</span><span class="file-date">${dateLabel(file.modified)}</span><span class="file-size">${bytes(file.size)}</span><button class="row-menu" type="button" aria-label="Review ${escapeHTML(file.name)}" title="Review this file" data-review-file="${escapeHTML(file.id)}">···</button></div>`;
    }).join('');
    return `<div class="table-head"><span>${withSelection ? `<label class="select-all-label"><input id="select-all" type="checkbox" aria-label="Select all files"> Name` : 'Name'}</span><span>Category</span><span>Last updated</span><span>Size</span><span></span></div>${rows}`;
  }
  function escapeHTML(text) { return String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

  function renderDashboard() {
    const total = files.reduce((sum, file) => sum + Number(file.size || 0), 0);
    const pct = Math.min(100, total / CAPACITY * 100);
    els['used-storage'].textContent = shortBytes(total);
    els['total-storage'].textContent = '15 GB';
    els['usage-percent'].textContent = `${Math.round(pct)}%`;
    els['storage-fill'].style.width = `${Math.max(1.5, pct)}%`;
    els['used-foot'].textContent = `${shortBytes(total)} used`;
    els['free-foot'].textContent = `${shortBytes(Math.max(0, CAPACITY - total))} free`;
    els['file-count-center'].textContent = files.length.toLocaleString();
    const usedPct = Math.round(pct);
    els['storage-message'].textContent = usedPct > 80 ? 'Storage is getting tight. Review a few large files.' : usedPct > 55 ? 'You’re using a good amount of your space.' : 'Your storage is looking good.';
    const categories = ['Documents','Images','Videos','Audio','Other'];
    const counts = Object.fromEntries(categories.map(cat => [cat, files.filter(f => f.type === cat).length]));
    const totalFiles = Math.max(1, files.length);
    let cursor = 0;
    const gradient = categories.map(cat => {
      const start = cursor; cursor += counts[cat] / totalFiles * 100;
      return `${colors[cat]} ${start}% ${cursor}%`;
    }).join(', ');
    els['category-donut'].style.background = `conic-gradient(${gradient})`;
    els['category-legend'].innerHTML = categories.map(cat => `<div class="legend-item"><i style="background:${colors[cat]}"></i><span>${cat}</span><strong>${counts[cat]}</strong></div>`).join('');

    const groups = duplicateGroups();
    const copies = duplicateCopies();
    const large = files.filter(f => f.size >= LARGE_LIMIT);
    const old = files.filter(isOld);
    els['duplicate-nav-count'].textContent = copies.length;
    const suggestions = [
      { key:'duplicates', icon:'▤', cls:'duplicate', title:'Possible duplicates', detail: groups.length ? `${groups.length} groups · ${bytes(copies.reduce((s,f)=>s+f.size,0))} in extra copies` : 'No matching content found', count: groups.length ? `${groups.length} groups` : 'All clear', action:'Review matches', empty:!groups.length },
      { key:'large', icon:'↗', cls:'large', title:'Taking up the most space', detail: large.length ? `${large.length} files over 100 MB · ${bytes(large.reduce((s,f)=>s+f.size,0))} total` : 'No files over 100 MB', count:`${large.length} files`, action:'Find the big ones', empty:!large.length },
      { key:'old', icon:'◷', cls:'old', title:'Not opened in a while', detail: old.length ? `${old.length} files older than 6 months` : 'Everything is fairly recent', count:`${old.length} files`, action:'Review older files', empty:!old.length }
    ];
    els['suggestion-grid'].innerHTML = suggestions.map(item => `<article class="suggestion-card ${item.empty ? 'empty' : ''}"><div class="suggestion-top"><span class="suggestion-icon ${item.cls}">${item.empty ? '✓' : item.icon}</span><span class="suggestion-count">${item.count}</span></div><h3>${item.title}</h3><p>${item.detail}</p><button class="suggestion-action" type="button" data-go="${item.key}">${item.action}<span>→</span></button></article>`).join('');
    els['suggestion-caption'].textContent = files.length ? 'A few things we spotted' : 'Add files to get started';
    const recent = files.slice().sort((a,b) => Number(b.addedAt || b.modified) - Number(a.addedAt || a.modified)).slice(0,5);
    els['recent-table'].innerHTML = tableHTML(recent);
    applyReveals(document);
  }

  const viewMeta = {
    duplicates: ['Possible duplicates','Matching files, ready for a closer look.'],
    large: ['Large files','The biggest items in your workspace, sorted by size.'],
    old: ['Older files','Items that haven’t been updated in more than six months.'],
    all: ['All files','Everything in your DriveDiet workspace.']
  };
  function listForView() {
    let list = files;
    if (view === 'duplicates') list = duplicateGroups().flat();
    if (view === 'large') list = files.filter(f => f.size >= LARGE_LIMIT);
    if (view === 'old') list = files.filter(isOld);
    const query = (els['search-input']?.value || '').trim().toLowerCase();
    if (query) list = list.filter(file => `${file.name} ${file.type}`.toLowerCase().includes(query));
    return sortFiles(list);
  }
  function renderList() {
    const list = listForView();
    els['main-table'].innerHTML = tableHTML(list, true);
    const selectAll = document.getElementById('select-all');
    if (selectAll) selectAll.checked = list.length > 0 && list.every(file => selected.has(file.id));
    els['list-footnote'].textContent = `${list.length} ${list.length === 1 ? 'file' : 'files'} shown · Large files are 100 MB or more · Older files were last updated over 6 months ago`;
    const button = document.getElementById('review-selected');
    if (button) {
      button.classList.toggle('hidden', selected.size === 0);
      button.textContent = `Review ${selected.size} selected`;
    }
    applyReveals(document);
  }
  function navigate(next) {
    view = next;
    selected.clear();
    const isDashboard = view === 'dashboard';
    els['overview-grid'].classList.toggle('hidden', !isDashboard);
    els['suggestions-section'].classList.toggle('hidden', !isDashboard);
    els['recent-section'].classList.toggle('hidden', !isDashboard);
    els['list-view'].classList.toggle('hidden', isDashboard);
    document.querySelectorAll('.nav-link').forEach(link => link.classList.toggle('active', link.dataset.view === view));
    if (isDashboard) {
      els['page-title'].textContent = 'A little space to breathe.';
      els['page-subtitle'].textContent = 'Here’s what’s taking up room in your workspace.';
      els['breadcrumb-current'].textContent = 'Overview';
    } else {
      els['page-title'].textContent = viewMeta[view][0];
      els['page-subtitle'].textContent = viewMeta[view][1];
      els['breadcrumb-current'].textContent = viewMeta[view][0];
      renderList();
    }
    if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  }

  function openReview(items, presetIds = []) {
    modalItems = [...new Map(items.map(item => [item.id, item])).values()];
    if (!modalItems.length) { showToast('There are no files to review here.'); return; }
    els['review-list'].innerHTML = modalItems.map(file => `<label class="review-item"><input type="checkbox" class="modal-check" data-modal-id="${escapeHTML(file.id)}" ${presetIds.includes(file.id) ? 'checked' : ''}><span class="review-item-name" title="${escapeHTML(file.name)}">${escapeHTML(file.name)}</span><span class="review-item-size">${bytes(file.size)}</span></label>`).join('');
    els['modal-copy'].textContent = modalItems.length === 1 ? 'Check this item if you want it removed from the DriveDiet workspace list.' : 'Choose which items you want removed from the DriveDiet workspace list.';
    els['review-modal'].classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    updateReviewSummary();
    document.getElementById('modal-close').focus();
  }
  function closeReview() { els['review-modal'].classList.add('hidden'); document.body.style.overflow = ''; modalItems = []; }
  function updateReviewSummary() {
    const checks = [...els['review-list'].querySelectorAll('.modal-check:checked')];
    const ids = checks.map(item => item.dataset.modalId);
    const amount = modalItems.filter(file => ids.includes(file.id)).reduce((sum,file) => sum + file.size,0);
    els['review-count'].textContent = `${ids.length} ${ids.length === 1 ? 'item' : 'items'} selected`;
    els['review-size'].textContent = `${bytes(amount)} listed`;
    els['confirm-cleanup'].disabled = ids.length === 0;
    els['confirm-cleanup'].style.opacity = ids.length ? '1' : '.55';
  }
  function confirmCleanup() {
    const ids = new Set([...els['review-list'].querySelectorAll('.modal-check:checked')].map(item => item.dataset.modalId));
    if (!ids.size) return;
    files = files.filter(file => !ids.has(file.id));
    selected.clear(); saveFiles(); closeReview(); renderDashboard();
    if (view !== 'dashboard') renderList();
    showToast(`${ids.size} ${ids.size === 1 ? 'item' : 'items'} removed from this workspace.`);
  }
  function showToast(message) {
    els.toast.textContent = message; els.toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2800);
  }
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let revealObserver = null;
  function applyReveals(scope) {
    if (reduceMotion) return;
    const selector = '.page-heading,.privacy-note,.overview-grid > article,.section-heading,.suggestion-card,.recent-block .table-card,.list-toolbar,.list-view .table-card,.file-row';
    const nodes = [...scope.querySelectorAll(selector)];
    nodes.forEach((node, index) => {
      if (!node.classList.contains('reveal')) {
        node.classList.add('reveal');
        if (node.classList.contains('suggestion-card')) node.style.setProperty('--reveal-delay', `${(index % 3) * 65}ms`);
      }
      if (revealObserver) revealObserver.observe(node);
      else node.classList.add('is-visible');
    });
  }
  function initMotion() {
    if (reduceMotion) return;
    const particleField = document.getElementById('ambient-particles');
    const particleTypes = ['fragment','fragment','fragment','speck','ring','spark'];
    for (let i = 0; i < 54; i++) {
      const particle = document.createElement('span');
      particle.className = `ambient-particle ${particleTypes[i % particleTypes.length]}`;
      particle.style.setProperty('--x', `${4 + Math.random() * 92}%`);
      particle.style.setProperty('--y', `${Math.random() * 100}%`);
      particle.style.setProperty('--duration', `${15 + Math.random() * 16}s`);
      particle.style.setProperty('--delay', `${-Math.random() * 25}s`);
      particle.style.setProperty('--drift-x', `${-28 + Math.random() * 56}px`);
      particle.style.setProperty('--drift-y', `${-55 + Math.random() * 35}px`);
      particle.style.setProperty('--opacity', `${0.24 + Math.random() * 0.25}`);
      particle.style.transform = `rotate(${Math.round(Math.random() * 65 - 32)}deg)`;
      particleField.appendChild(particle);
    }
    revealObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); revealObserver.unobserve(entry.target); }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -28px 0px' }) : null;
    applyReveals(document);

    const aura = document.getElementById('cursor-aura');
    if (window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
      let frame = 0, x = 0, y = 0;
      window.addEventListener('pointermove', event => {
        x = event.clientX; y = event.clientY;
        if (frame) return;
        frame = requestAnimationFrame(() => { aura.style.left = `${x}px`; aura.style.top = `${y}px`; aura.classList.add('active'); frame = 0; });
      }, { passive:true });
      document.addEventListener('pointerdown', () => {
        aura.classList.add('pulse');
        setTimeout(() => aura.classList.remove('pulse'), 260);
      }, { passive:true });
    }
    document.addEventListener('pointerdown', event => {
      const target = event.target.closest('.button,.nav-link,.suggestion-card,.suggestion-action');
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'interaction-ripple';
      ripple.style.left = `${event.clientX - rect.left}px`;
      ripple.style.top = `${event.clientY - rect.top}px`;
      target.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
    }, { passive:true });
  }
  async function fingerprint(file) {
    const chunkSize = 4 * 1024 * 1024;
    const pieces = [];
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const data = new Uint8Array(await file.slice(offset, Math.min(file.size, offset + chunkSize)).arrayBuffer());
      if (globalThis.crypto?.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', data);
        pieces.push([...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join(''));
      } else {
        let h1 = 2166136261, h2 = 5381;
        for (const byte of data) { h1 = Math.imul(h1 ^ byte, 16777619); h2 = Math.imul(h2, 33) ^ byte; }
        pieces.push(`${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${data.length}`);
      }
    }
    const joined = new TextEncoder().encode(pieces.join(':'));
    if (globalThis.crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', joined);
      return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join('');
    }
    return `local-${pieces.join(':')}`;
  }
  async function importFiles(fileList) {
    const incoming = [...fileList].filter(file => file.size > 0);
    if (!incoming.length) { showToast('Choose one or more non-empty files to scan.'); return; }
    showToast(`Scanning ${incoming.length} ${incoming.length === 1 ? 'file' : 'files'} on this device…`);
    const additions = [];
    for (const file of incoming) {
      try {
        const fp = await fingerprint(file);
        const modified = file.lastModified || Date.now();
        additions.push({ id: `local-${fp}-${modified}-${Math.random().toString(36).slice(2,7)}`, name: file.name, size: file.size, modified, type: fileType(file.name), fingerprint: fp, source: 'local', addedAt: Date.now() });
      } catch {
        additions.push({ id: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`, name: file.name, size: file.size, modified: file.lastModified || Date.now(), type: fileType(file.name), fingerprint: null, source: 'local', addedAt: Date.now() });
      }
    }
    files.push(...additions); saveFiles(); renderDashboard(); if (view !== 'dashboard') renderList();
    showToast(`Scanned ${additions.length} ${additions.length === 1 ? 'file' : 'files'}.`);
  }

  document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', event => { event.preventDefault(); navigate(link.dataset.view); }));
  document.addEventListener('click', event => {
    const go = event.target.closest('[data-go]');
    if (go) navigate(go.dataset.go);
    const review = event.target.closest('[data-review-file]');
    if (review) { const file = files.find(item => item.id === review.dataset.reviewFile); if (file) openReview([file], [file.id]); }
  });
  document.addEventListener('change', event => {
    const checkbox = event.target.closest('[data-select-id]');
    if (checkbox) { if (checkbox.checked) selected.add(checkbox.dataset.selectId); else selected.delete(checkbox.dataset.selectId); renderList(); return; }
    if (event.target.id === 'select-all') {
      const ids = listForView().map(file => file.id);
      if (event.target.checked) ids.forEach(id => selected.add(id)); else ids.forEach(id => selected.delete(id));
      renderList();
    }
    if (event.target.classList.contains('modal-check')) updateReviewSummary();
  });
  els['search-input'].addEventListener('input', renderList);
  els['sort-select'].addEventListener('change', renderList);
  els['file-picker'].addEventListener('change', event => { importFiles(event.target.files); event.target.value = ''; });
  els['folder-picker'].addEventListener('change', event => { importFiles(event.target.files); event.target.value = ''; });
  document.getElementById('dismiss-note').addEventListener('click', () => document.querySelector('.privacy-note').classList.add('hidden'));
  document.getElementById('reset-demo').addEventListener('click', () => {
    if (!confirm('Restore the original sample files? This clears the current DriveDiet workspace list.')) return;
    files = structuredClone(sampleFiles); saveFiles(); selected.clear(); renderDashboard(); navigate('dashboard'); showToast('Sample workspace restored.');
  });
  document.getElementById('modal-close').addEventListener('click', closeReview);
  document.getElementById('cancel-review').addEventListener('click', closeReview);
  document.getElementById('confirm-cleanup').addEventListener('click', confirmCleanup);
  document.getElementById('review-modal').addEventListener('click', event => { if (event.target === els['review-modal']) closeReview(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !els['review-modal'].classList.contains('hidden')) closeReview(); });
  document.body.addEventListener('click', event => {
    if (event.target.id === 'review-selected') openReview(files.filter(file => selected.has(file.id)), [...selected]);
  });
  document.querySelector('.list-toolbar').insertAdjacentHTML('beforeend', '<button class="button button-primary hidden" id="review-selected" type="button">Review selected</button>');
  els['review-selected'] = document.getElementById('review-selected');
  if (location.hash && viewMeta[location.hash.slice(1)]) view = location.hash.slice(1);
  initMotion();
  renderDashboard(); navigate(view);
})();
