(() => {
  'use strict';

  const LARGE_LIMIT = 100 * 1024 ** 2;
  const OLD_LIMIT_DAYS = 180;
  const DAY = 86400000;
  const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const GOOGLE_FOLDER_MIME = 'application/vnd.google-apps.folder';
  const colors = { Documents: '#6d83ef', Images: '#e98a7b', Videos: '#9b83eb', Audio: '#59bd96', Other: '#b6bfce' };
  const extMap = {
    doc: 'Documents', docx: 'Documents', pdf: 'Documents', txt: 'Documents', rtf: 'Documents', xls: 'Documents', xlsx: 'Documents', ppt: 'Documents', pptx: 'Documents', csv: 'Documents', md: 'Documents',
    jpg: 'Images', jpeg: 'Images', png: 'Images', gif: 'Images', webp: 'Images', heic: 'Images', svg: 'Images', raw: 'Images', psd: 'Images',
    mp4: 'Videos', mov: 'Videos', avi: 'Videos', mkv: 'Videos', webm: 'Videos', m4v: 'Videos',
    mp3: 'Audio', wav: 'Audio', m4a: 'Audio', flac: 'Audio', aac: 'Audio', ogg: 'Audio'
  };
  const typeMeta = { Documents: { icon: 'D', cls: 'doc' }, Images: { icon: '▧', cls: 'image' }, Videos: { icon: '▶', cls: 'video' }, Audio: { icon: '♫', cls: 'audio' }, Other: { icon: '•', cls: 'other' } };
  const config = window.DriveDietConfig || {};
  const googleConfigured = Boolean(config.googleClientId && config.googleApiKey && config.googleProjectNumber);
  const ids = [
    'page-title','page-subtitle','breadcrumb-current','overview-grid','suggestions-section','recent-section','list-view',
    'suggestion-grid','recent-table','main-table','file-count-center','category-donut','category-legend','used-storage',
    'total-storage','source-count','used-foot','free-foot','storage-message','duplicate-nav-count','suggestion-caption',
    'list-footnote','search-input','sort-select','review-selected','export-selected','folder-picker','file-picker','toast',
    'review-modal','review-list','review-count','review-size','confirm-cleanup','modal-copy','modal-disclaimer','modal-source-label'
  ];
  const els = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
  let files = [];
  let view = location.hash && ['duplicates','large','old','all'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
  let selected = new Set();
  let modalItems = [];
  let toastTimer;
  let accessToken = '';
  let googleConsentRequested = false;
  let revealObserver = null;
  const deviceHandles = new Map();
  let googlePickerReady = false;

  function bytes(value) {
    if (!value) return '0 B';
    const units = ['B','KB','MB','GB','TB'];
    const power = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    const amount = value / (1024 ** power);
    return (amount >= 100 ? amount.toFixed(0) : amount >= 10 ? amount.toFixed(1) : amount.toFixed(2).replace(/\.00$/, '')) + ' ' + units[power];
  }

  function dateLabel(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return 'Unknown';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fileType(name, mimeType) {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) return 'Images';
    if (mime.startsWith('video/')) return 'Videos';
    if (mime.startsWith('audio/')) return 'Audio';
    if (mime.startsWith('text/') || mime.includes('document') || mime.includes('spreadsheet') || mime.includes('presentation')) return 'Documents';
    const ext = String(name || '').includes('.') ? String(name).split('.').pop().toLowerCase() : '';
    return extMap[ext] || 'Other';
  }

  function isOld(file) {
    return Number(file.modified || 0) > 0 && Date.now() - Number(file.modified) > OLD_LIMIT_DAYS * DAY;
  }

  function escapeHTML(text) {
    return String(text ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  }

  function duplicateGroups() {
    const map = new Map();
    for (const file of files) {
      if (!file.fingerprint || !file.sizeKnown) continue;
      const key = file.source + ':' + file.fingerprint;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(file);
    }
    return [...map.values()].filter(group => group.length > 1);
  }

  function duplicateSavings(groups) {
    return groups.reduce((sum, group) => {
      const sizes = group.filter(file => file.sizeKnown).map(file => file.size).sort((a, b) => a - b);
      return sum + sizes.slice(1).reduce((part, size) => part + size, 0);
    }, 0);
  }

  function canClean(file) {
    if (file.source === 'drive') return file.canTrash === true;
    return deviceHandles.has(file.id);
  }

  function sortFiles(list) {
    const mode = els['sort-select']?.value || 'name';
    return list.slice().sort((a, b) => {
      if (mode === 'size-desc') return Number(b.size || 0) - Number(a.size || 0);
      if (mode === 'size-asc') return Number(a.size || 0) - Number(b.size || 0);
      if (mode === 'date-desc') return Number(b.modified || 0) - Number(a.modified || 0);
      if (mode === 'date-asc') return Number(a.modified || 0) - Number(b.modified || 0);
      return String(a.name).localeCompare(String(b.name));
    });
  }

  function sourceLabel(file) {
    if (file.source === 'drive') return 'Google Drive';
    return file.readOnly ? 'Device · review only' : 'This device';
  }

  function tableHTML(list, withSelection) {
    if (!list.length) {
      const hint = files.length ? 'Try a different section or search.' : 'Scan a device folder or choose files in Google Drive to begin.';
      return '<div class="empty-state"><strong>No files in this view.</strong>' + hint + '</div>';
    }
    const rows = list.map(file => {
      const meta = typeMeta[file.type] || typeMeta.Other;
      const checkbox = withSelection
        ? '<input class="row-check" type="checkbox" aria-label="Select ' + escapeHTML(file.name) + '" data-select-id="' + escapeHTML(file.id) + '" ' + (selected.has(file.id) ? 'checked' : '') + '>'
        : '';
      const location = file.location ? '<small class="file-location">' + escapeHTML(file.location) + '</small>' : '';
      const size = file.sizeKnown ? bytes(file.size) : 'Not provided by Drive';
      const action = file.webViewLink
        ? '<a class="row-menu row-open" href="' + escapeHTML(file.webViewLink) + '" target="_blank" rel="noopener" aria-label="Open ' + escapeHTML(file.name) + ' in Google Drive" title="Open in Google Drive">↗</a>'
        : '<button class="row-menu" type="button" aria-label="Review ' + escapeHTML(file.name) + '" title="Review this file" data-review-file="' + escapeHTML(file.id) + '">···</button>';
      return '<div class="file-row"><div class="file-name-cell">' + checkbox + '<span class="file-type-icon ' + meta.cls + '">' + meta.icon + '</span><span class="file-name-stack"><span class="file-name" title="' + escapeHTML(file.name) + '">' + escapeHTML(file.name) + '</span>' + location + '</span></div><span class="file-source">' + escapeHTML(sourceLabel(file)) + '</span><span class="file-date">' + dateLabel(file.modified) + '</span><span class="file-size">' + size + '</span>' + action + '</div>';
    }).join('');
    return '<div class="table-head"><span>' + (withSelection ? '<label class="select-all-label"><input id="select-all" type="checkbox" aria-label="Select files from one source"> Name' : 'Name') + '</span><span>Source</span><span>Last updated</span><span>Size</span><span></span></div>' + rows;
  }

  function renderDashboard() {
    const knownBytes = files.reduce((sum, file) => sum + (file.sizeKnown ? Number(file.size || 0) : 0), 0);
    const sourceCount = new Set(files.map(file => file.source)).size;
    els['used-storage'].textContent = bytes(knownBytes);
    els['total-storage'].textContent = files.length + (files.length === 1 ? ' file scanned' : ' files scanned');
    els['source-count'].textContent = sourceCount + (sourceCount === 1 ? ' source' : ' sources');
    els['used-foot'].textContent = files.filter(file => file.sizeKnown).length + ' known file sizes';
    els['free-foot'].textContent = files.some(file => !file.sizeKnown) ? 'Some Drive file sizes are unavailable' : 'Does not represent full account quota';
    els['file-count-center'].textContent = files.length.toLocaleString();

    const categories = ['Documents','Images','Videos','Audio','Other'];
    const counts = Object.fromEntries(categories.map(category => [category, files.filter(file => file.type === category).length]));
    const totalFiles = Math.max(1, files.length);
    let cursor = 0;
    const gradient = categories.map(category => {
      const start = cursor;
      cursor += counts[category] / totalFiles * 100;
      return colors[category] + ' ' + start + '% ' + cursor + '%';
    }).join(', ');
    els['category-donut'].style.background = 'conic-gradient(' + gradient + ')';
    els['category-legend'].innerHTML = categories.map(category => '<div class="legend-item"><i style="background:' + colors[category] + '"></i><span>' + category + '</span><strong>' + counts[category] + '</strong></div>').join('');

    const groups = duplicateGroups();
    const large = files.filter(file => file.sizeKnown && file.size >= LARGE_LIMIT);
    const old = files.filter(isOld);
    const totalLargeBytes = large.reduce((sum, file) => sum + file.size, 0);
    const savings = duplicateSavings(groups);
    els['duplicate-nav-count'].textContent = groups.reduce((sum, group) => sum + group.length, 0);
    const suggestions = [
      { key:'duplicates', icon:'▤', cls:'duplicate', title:'Exact duplicate files', detail: groups.length ? groups.length + ' groups · up to ' + bytes(savings) + ' repeated data' : 'No verified matches in this selection', count: groups.length + (groups.length === 1 ? ' group' : ' groups'), action:'Review matches', empty:!groups.length },
      { key:'large', icon:'↗', cls:'large', title:'Large files', detail: large.length ? large.length + ' files over 100 MB · ' + bytes(totalLargeBytes) + ' combined' : 'No selected files over 100 MB', count:large.length + ' files', action:'Review large files', empty:!large.length },
      { key:'old', icon:'◷', cls:'old', title:'Not updated recently', detail: old.length ? old.length + ' files not updated for over 6 months' : 'No selected files older than 6 months', count:old.length + ' files', action:'Review older files', empty:!old.length }
    ];
    els['suggestion-grid'].innerHTML = suggestions.map(item => '<article class="suggestion-card ' + (item.empty ? 'empty' : '') + '"><div class="suggestion-top"><span class="suggestion-icon ' + item.cls + '">' + (item.empty ? '✓' : item.icon) + '</span><span class="suggestion-count">' + item.count + '</span></div><h3>' + item.title + '</h3><p>' + item.detail + '</p><button class="suggestion-action" type="button" data-go="' + item.key + '">' + item.action + '<span>→</span></button></article>').join('');
    els['suggestion-caption'].textContent = files.length ? 'Suggestions apply to the files you selected' : 'Scan a source to get started';
    els['storage-message'].textContent = files.length
      ? 'Review results are based only on files you selected. No account-wide storage estimate is implied.'
      : 'Choose files to see what is taking up space.';
    const status = document.getElementById('source-status');
    status.textContent = files.length ? sourceCount + (sourceCount === 1 ? ' SOURCE SCANNED' : ' SOURCES SCANNED') : 'NO FILES SCANNED';

    const recent = files.slice().sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0)).slice(0, 5);
    els['recent-table'].innerHTML = tableHTML(recent, false);
    applyReveals(document);
  }

  const viewMeta = {
    duplicates: ['Exact duplicate files','Matching content in the same source, grouped for review.'],
    large: ['Large files','Files of 100 MB or more in the current selection.'],
    old: ['Older files','Files that have not been updated in more than six months.'],
    all: ['All scanned files','Everything in the current DriveDiet workspace.']
  };

  function listForView() {
    let list = files;
    if (view === 'duplicates') list = duplicateGroups().flat();
    if (view === 'large') list = files.filter(file => file.sizeKnown && file.size >= LARGE_LIMIT);
    if (view === 'old') list = files.filter(isOld);
    const query = (els['search-input']?.value || '').trim().toLowerCase();
    if (query) list = list.filter(file => [file.name, file.type, sourceLabel(file), file.location].join(' ').toLowerCase().includes(query));
    return sortFiles(list);
  }

  function renderList() {
    const list = listForView();
    els['main-table'].innerHTML = tableHTML(list, true);
    const selectAll = document.getElementById('select-all');
    const selectable = list.filter(file => selected.has(file.id));
    if (selectAll) selectAll.checked = list.length > 0 && selectable.length === list.length;
    els['list-footnote'].textContent = list.length + (list.length === 1 ? ' file shown' : ' files shown') + ' · Review one source at a time · Items without a remove permission can still be inspected and exported.';
    els['review-selected'].classList.toggle('hidden', selected.size === 0);
    els['review-selected'].textContent = 'Review ' + selected.size + (selected.size === 1 ? ' selected file' : ' selected files');
    els['export-selected'].classList.toggle('hidden', selected.size === 0);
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
      els['page-title'].textContent = 'Find space you can reclaim.';
      els['page-subtitle'].textContent = 'Scan a folder on this device or choose files in Google Drive.';
      els['breadcrumb-current'].textContent = 'Overview';
    } else {
      els['page-title'].textContent = viewMeta[view][0];
      els['page-subtitle'].textContent = viewMeta[view][1];
      els['breadcrumb-current'].textContent = viewMeta[view][0];
      renderList();
    }
    if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3600);
  }

  function canUseWebCrypto() {
    return Boolean(globalThis.crypto && globalThis.crypto.subtle);
  }

  async function fingerprint(file) {
    if (!canUseWebCrypto()) return null;
    const chunkSize = 4 * 1024 * 1024;
    const pieces = [];
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const data = new Uint8Array(await file.slice(offset, Math.min(file.size, offset + chunkSize)).arrayBuffer());
      const digest = await crypto.subtle.digest('SHA-256', data);
      pieces.push([...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join(''));
    }
    const joined = new TextEncoder().encode(pieces.join(':'));
    const finalDigest = await crypto.subtle.digest('SHA-256', joined);
    return [...new Uint8Array(finalDigest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function makeDeviceRecords(candidates, sourceDescription, rootHandle) {
    const buckets = new Map();
    candidates.forEach(candidate => {
      const key = String(candidate.file.size);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(candidate);
    });
    const hashCandidates = [...buckets.values()].filter(group => group.length > 1).flat();
    if (hashCandidates.length && canUseWebCrypto()) showToast('Checking content for ' + hashCandidates.length + ' same-size files…');
    const fingerprints = new Map();
    for (let index = 0; index < hashCandidates.length; index++) {
      const candidate = hashCandidates[index];
      try { fingerprints.set(candidate, await fingerprint(candidate.file)); }
      catch { fingerprints.set(candidate, null); }
      if (index && index % 8 === 0) showToast('Checking possible duplicates · ' + (index + 1) + ' of ' + hashCandidates.length);
    }
    const now = Date.now();
    return candidates.map(candidate => {
      const modified = Number(candidate.file.lastModified || 0);
      const id = 'device:' + Math.random().toString(36).slice(2) + ':' + now;
      if (candidate.parent && candidate.entryName) {
        deviceHandles.set(id, { root:rootHandle, parent:candidate.parent, entryName:candidate.entryName, size:candidate.file.size, modified });
      }
      return {
        id, name:candidate.file.name, size:candidate.file.size, sizeKnown:true, modified,
        type:fileType(candidate.file.name), fingerprint:fingerprints.get(candidate) || null,
        source:'device', location:candidate.relativePath || candidate.file.name,
        readOnly:!(candidate.parent && candidate.entryName), addedAt:now
      };
    });
  }

  function mergeRecords(additions, replaceDevice) {
    if (replaceDevice) {
      const oldDeviceIds = files.filter(file => file.source === 'device').map(file => file.id);
      files = files.filter(file => file.source !== 'device');
      oldDeviceIds.forEach(id => deviceHandles.delete(id));
    }
    const byId = new Map(files.map(file => [file.id, file]));
    additions.forEach(file => byId.set(file.id, file));
    files = [...byId.values()];
    selected.clear();
    renderDashboard();
    if (view !== 'dashboard') renderList();
  }

  async function walkDirectory(directory, prefix, results, rootHandle) {
    for await (const [entryName, entry] of directory.entries()) {
      if (entry.kind === 'directory') {
        await walkDirectory(entry, prefix ? prefix + '/' + entryName : entryName, results, rootHandle);
      } else if (entry.kind === 'file') {
        const file = await entry.getFile();
        results.push({ file, parent:directory, entryName, relativePath:prefix ? prefix + '/' + entryName : entryName, root:rootHandle });
      }
    }
  }

  async function scanDeviceFolder() {
    if (typeof window.showDirectoryPicker !== 'function') {
      showToast('This browser can scan a folder, but direct cleanup needs a browser with folder write access.');
      els['folder-picker'].click();
      return;
    }
    try {
      const root = await window.showDirectoryPicker({ mode:'read' });
      const candidates = [];
      await walkDirectory(root, root.name, candidates, root);
      if (!candidates.length) {
        mergeRecords([], true);
        showToast('That folder has no files to review.');
        return;
      }
      const records = await makeDeviceRecords(candidates, 'device folder', root);
      mergeRecords(records, true);
      const writable = records.filter(record => !record.readOnly).length;
      showToast('Scanned ' + records.length + ' device files. ' + writable + ' can be removed after review.');
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      showToast(error && error.message ? error.message : 'Could not scan that folder.');
    }
  }

  async function scanReadOnlyFiles(fileList) {
    const incoming = [...fileList].filter(file => file && typeof file.size === 'number');
    if (!incoming.length) { showToast('Choose a file or folder to scan.'); return; }
    const candidates = incoming.map(file => ({
      file,
      relativePath:file.webkitRelativePath || file.name
    }));
    const records = await makeDeviceRecords(candidates, 'device files', null);
    mergeRecords(records, false);
    showToast('Scanned ' + records.length + ' device files. This browser grants review-only access.');
  }

  function loadScript(id, src) {
    return new Promise((resolve, reject) => {
      const existing = document.getElementById(id);
      if (existing) {
        if (existing.dataset.loaded === 'true') { resolve(); return; }
        existing.addEventListener('load', () => resolve(), { once:true });
        existing.addEventListener('error', () => reject(new Error('A Google library could not be loaded.')), { once:true });
        return;
      }
      const script = document.createElement('script');
      script.id = id;
      script.src = src;
      script.async = true;
      script.onload = () => { script.dataset.loaded = 'true'; resolve(); };
      script.onerror = () => reject(new Error('A Google library could not be loaded.'));
      document.head.appendChild(script);
    });
  }

  async function prepareGooglePicker() {
    if (!googleConfigured) return false;
    try {
      await Promise.all([
        loadScript('drivediet-gsi', 'https://accounts.google.com/gsi/client'),
        loadScript('drivediet-gapi', 'https://apis.google.com/js/api.js')
      ]);
      await new Promise((resolve, reject) => {
        if (!window.gapi || typeof window.gapi.load !== 'function') { reject(new Error('Google Picker is not available.')); return; }
        window.gapi.load('picker', resolve);
      });
      googlePickerReady = true;
      return true;
    } catch (error) {
      showToast(error.message || 'Google Drive setup could not be loaded.');
      return false;
    }
  }

  function requestDriveToken() {
    return new Promise((resolve, reject) => {
      if (!window.google || !google.accounts || !google.accounts.oauth2) {
        reject(new Error('Google authorization is not ready.'));
        return;
      }
      const tokenClient = google.accounts.oauth2.initTokenClient({
        client_id:config.googleClientId,
        scope:DRIVE_FILE_SCOPE,
        callback:response => {
          if (response.error || !response.access_token) {
            reject(new Error(response.error_description || response.error || 'Google did not return access.'));
            return;
          }
          googleConsentRequested = true;
          accessToken = response.access_token;
          resolve(accessToken);
        },
        error_callback:error => reject(new Error(error && error.message ? error.message : 'Google authorization was closed.'))
      });
      tokenClient.requestAccessToken({ prompt:googleConsentRequested ? '' : 'consent' });
    });
  }

  async function getDriveFile(id, token, pickerDoc) {
    const fields = 'id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,parents,ownedByMe,capabilities(canTrash)';
    const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=' + encodeURIComponent(fields) + '&key=' + encodeURIComponent(config.googleApiKey);
    const response = await fetch(url, { headers:{ Authorization:'Bearer ' + token } });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error && body.error.message ? body.error.message : 'Could not read a selected Drive file.');
    }
    const data = await response.json();
    if (data.mimeType === GOOGLE_FOLDER_MIME) return null;
    const sizeKnown = data.size !== undefined && Number.isFinite(Number(data.size));
    const modified = data.modifiedTime ? Date.parse(data.modifiedTime) : 0;
    return {
      id:'drive:' + data.id,
      driveId:data.id,
      name:data.name || pickerDoc.name || 'Untitled file',
      size:sizeKnown ? Number(data.size) : 0,
      sizeKnown,
      modified:Number.isFinite(modified) ? modified : 0,
      type:fileType(data.name || pickerDoc.name, data.mimeType || pickerDoc.mimeType),
      fingerprint:data.md5Checksum ? 'md5:' + data.md5Checksum.toLowerCase() : null,
      source:'drive',
      location:'Chosen in Google Drive',
      webViewLink:data.webViewLink || pickerDoc.url || '',
      canTrash:Boolean(data.capabilities && data.capabilities.canTrash),
      addedAt:Date.now()
    };
  }

  async function handlePickerResponse(data) {
    if (data[google.picker.Response.ACTION] === google.picker.Action.CANCEL) return;
    if (data[google.picker.Response.ACTION] !== google.picker.Action.PICKED) return;
    const picked = data[google.picker.Response.DOCUMENTS] || [];
    if (!picked.length) { showToast('Choose one or more files in Google Drive.'); return; }
    const token = accessToken;
    const records = [];
    const failures = [];
    for (let start = 0; start < picked.length; start += 8) {
      const batch = picked.slice(start, start + 8);
      const responses = await Promise.allSettled(batch.map(doc => getDriveFile(doc.id, token, doc)));
      responses.forEach(result => {
        if (result.status === 'fulfilled' && result.value) records.push(result.value);
        else if (result.status === 'rejected') failures.push(result.reason);
      });
    }
    mergeRecords(records, false);
    if (failures.length) showToast('Scanned ' + records.length + ' files; ' + failures.length + ' could not be read.');
    else showToast('Scanned ' + records.length + ' selected Drive files.');
  }

  async function chooseDriveFiles() {
    if (!googleConfigured) {
      showToast('Google Drive needs a client ID, API key, and project number. Open Setup details.');
      return;
    }
    if (!googlePickerReady) {
      showToast('Google Drive setup is still loading. Try again in a moment.');
      return;
    }
    try {
      const token = await requestDriveToken();
      const picker = new google.picker.PickerBuilder()
        .addView(google.picker.ViewId.DOCS)
        .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
        .setOAuthToken(token)
        .setDeveloperKey(config.googleApiKey)
        .setAppId(String(config.googleProjectNumber))
        .setCallback(handlePickerResponse)
        .build();
      picker.setVisible(true);
    } catch (error) {
      showToast(error && error.message ? error.message : 'Google Drive could not be opened.');
    }
  }

  function openReview(items, presetIds) {
    const unique = [...new Map(items.map(item => [item.id, item])).values()];
    const sources = new Set(unique.map(item => item.source));
    if (sources.size > 1) { showToast('Review one source at a time.'); return; }
    modalItems = unique;
    const source = modalItems[0] ? modalItems[0].source : '';
    const driveSource = source === 'drive';
    els['modal-source-label'].textContent = driveSource ? 'GOOGLE DRIVE' : 'THIS DEVICE';
    els['modal-copy'].textContent = driveSource
      ? 'Select only the files you are ready to move to Google Drive Trash.'
      : 'Select only the files you are ready to delete from the scanned folder.';
    els['modal-disclaimer'].textContent = driveSource
      ? 'Drive moves files to Trash. They can be restored for up to 30 days. Files you do not own cannot be moved.'
      : 'Selected device files are permanently deleted from the scanned folder. This cannot be undone by DriveDiet.';
    document.getElementById('modal-title').textContent = driveSource ? 'Review Google Drive files' : 'Review device files';
    els['confirm-cleanup'].textContent = driveSource ? 'Move to Drive Trash' : 'Delete from device';
    els['review-list'].innerHTML = modalItems.map(file => {
      const allowed = canClean(file);
      const checked = presetIds && presetIds.includes(file.id) && allowed;
      const disabled = allowed ? '' : ' disabled';
      const size = file.sizeKnown ? bytes(file.size) : 'Size unavailable';
      const issue = allowed ? '' : '<small class="review-item-note">' + (driveSource ? 'You do not have permission to trash this file.' : 'This browser only allowed a read-only scan.') + '</small>';
      return '<label class="review-item"><input type="checkbox" class="modal-check" data-modal-id="' + escapeHTML(file.id) + '"' + (checked ? ' checked' : '') + disabled + '><span class="review-item-stack"><span class="review-item-name" title="' + escapeHTML(file.name) + '">' + escapeHTML(file.name) + '</span>' + issue + '</span><span class="review-item-size">' + size + '</span></label>';
    }).join('');
    els['review-modal'].classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    updateReviewSummary();
    document.getElementById('modal-close').focus();
  }

  function closeReview() {
    els['review-modal'].classList.add('hidden');
    document.body.style.overflow = '';
    modalItems = [];
  }

  function checkedReviewFiles() {
    const ids = new Set([...els['review-list'].querySelectorAll('.modal-check:checked')].map(item => item.dataset.modalId));
    return modalItems.filter(file => ids.has(file.id));
  }

  function updateReviewSummary() {
    const checked = checkedReviewFiles();
    const knownBytes = checked.reduce((sum, file) => sum + (file.sizeKnown ? Number(file.size || 0) : 0), 0);
    els['review-count'].textContent = checked.length + (checked.length === 1 ? ' file selected' : ' files selected');
    els['review-size'].textContent = bytes(knownBytes) + (checked.some(file => !file.sizeKnown) ? ' known' : '');
    els['confirm-cleanup'].disabled = checked.length === 0 || checked.some(file => !canClean(file));
  }

  function csvCell(value) {
    return '"' + String(value ?? '').replace(/"/g, '""') + '"';
  }

  function downloadCSV(items, name) {
    if (!items.length) { showToast('Select files before downloading a list.'); return; }
    const rows = [['name','source','location','size_bytes','last_updated','drive_url']];
    items.forEach(file => rows.push([file.name, sourceLabel(file), file.location || '', file.sizeKnown ? file.size : '', file.modified ? new Date(file.modified).toISOString() : '', file.webViewLink || '']));
    const blob = new Blob([rows.map(row => row.map(csvCell).join(',')).join('\r\n')], { type:'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name || 'drivediet-review.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function trashDriveFiles(items) {
    const token = await requestDriveToken();
    const success = [];
    const failures = [];
    for (const file of items) {
      const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(file.driveId) + '?supportsAllDrives=true&fields=id,trashed&key=' + encodeURIComponent(config.googleApiKey);
      try {
        const response = await fetch(url, { method:'PATCH', headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' }, body:JSON.stringify({ trashed:true }) });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error && body.error.message ? body.error.message : 'Google Drive rejected the move to Trash.');
        }
        success.push(file);
      } catch (error) {
        failures.push({ file, error });
      }
    }
    return { success, failures };
  }

  async function deleteDeviceFiles(items) {
    const success = [];
    const failures = [];
    const firstHandle = items.length ? deviceHandles.get(items[0].id) : null;
    if (!firstHandle || !firstHandle.root || typeof firstHandle.root.requestPermission !== 'function') {
      throw new Error('This browser cannot write to the scanned folder.');
    }
    const permission = await firstHandle.root.requestPermission({ mode:'readwrite' });
    if (permission !== 'granted') throw new Error('Folder write permission was not granted.');
    for (const file of items) {
      const handle = deviceHandles.get(file.id);
      if (!handle) { failures.push({ file, error:new Error('The folder handle is no longer available.') }); continue; }
      try {
        const current = await handle.parent.getFileHandle(handle.entryName);
        const freshFile = await current.getFile();
        if (freshFile.size !== handle.size || Number(freshFile.lastModified || 0) !== handle.modified) {
          throw new Error('This file changed after the scan. Scan the folder again before removing it.');
        }
        await handle.parent.removeEntry(handle.entryName);
        success.push(file);
        deviceHandles.delete(file.id);
      } catch (error) {
        failures.push({ file, error });
      }
    }
    return { success, failures };
  }

  async function confirmCleanup() {
    const checked = checkedReviewFiles();
    if (!checked.length) return;
    els['confirm-cleanup'].disabled = true;
    els['confirm-cleanup'].textContent = 'Cleaning up…';
    const source = checked[0].source;
    try {
      const result = source === 'drive' ? await trashDriveFiles(checked) : await deleteDeviceFiles(checked);
      const completedIds = new Set(result.success.map(file => file.id));
      files = files.filter(file => !completedIds.has(file.id));
      selected.clear();
      const failures = result.failures.length;
      closeReview();
      renderDashboard();
      if (view !== 'dashboard') renderList();
      if (failures) showToast(result.success.length + ' cleaned up; ' + failures + ' could not be changed. Review remaining items.');
      else showToast(source === 'drive' ? result.success.length + ' files moved to Google Drive Trash.' : result.success.length + ' files deleted from the device.');
    } catch (error) {
      els['confirm-cleanup'].textContent = source === 'drive' ? 'Move to Drive Trash' : 'Delete from device';
      updateReviewSummary();
      showToast(error && error.message ? error.message : 'The cleanup could not be completed.');
    }
  }

  function clearScan() {
    files = [];
    selected.clear();
    deviceHandles.clear();
    closeReview();
    renderDashboard();
    if (view !== 'dashboard') renderList();
    showToast('Scan results cleared. Your original files were not changed.');
  }

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  function applyReveals(scope) {
    if (reduceMotion) return;
    const selector = '.page-heading,.privacy-note,.overview-grid > article,.section-heading,.suggestion-card,.recent-block .table-card,.list-toolbar,.list-view .table-card,.file-row';
    const nodes = [...scope.querySelectorAll(selector)];
    nodes.forEach((node, index) => {
      if (!node.classList.contains('reveal')) {
        node.classList.add('reveal');
        if (node.classList.contains('suggestion-card')) node.style.setProperty('--reveal-delay', (index % 3) * 65 + 'ms');
      }
      if (revealObserver) revealObserver.observe(node);
      else node.classList.add('is-visible');
    });
  }

  function initMotion() {
    if (reduceMotion) return;
    const particleField = document.getElementById('ambient-particles');
    const particleTypes = ['fragment','fragment','fragment','speck','ring','spark'];
    for (let index = 0; index < 54; index++) {
      const particle = document.createElement('span');
      particle.className = 'ambient-particle ' + particleTypes[index % particleTypes.length];
      particle.style.setProperty('--x', (4 + Math.random() * 92) + '%');
      particle.style.setProperty('--y', (Math.random() * 100) + '%');
      particle.style.setProperty('--duration', (15 + Math.random() * 16) + 's');
      particle.style.setProperty('--delay', (-Math.random() * 25) + 's');
      particle.style.setProperty('--drift-x', (-28 + Math.random() * 56) + 'px');
      particle.style.setProperty('--drift-y', (-55 + Math.random() * 35) + 'px');
      particle.style.setProperty('--opacity', (0.24 + Math.random() * 0.25));
      particleField.appendChild(particle);
    }
    revealObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); revealObserver.unobserve(entry.target); }
      });
    }, { threshold:0.1, rootMargin:'0px 0px -28px 0px' }) : null;
    applyReveals(document);

    const aura = document.getElementById('cursor-aura');
    if (window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
      let frame = 0;
      let x = 0;
      let y = 0;
      window.addEventListener('pointermove', event => {
        x = event.clientX;
        y = event.clientY;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          aura.style.left = x + 'px';
          aura.style.top = y + 'px';
          aura.classList.add('active');
          frame = 0;
        });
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
      ripple.style.left = event.clientX - rect.left + 'px';
      ripple.style.top = event.clientY - rect.top + 'px';
      target.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
    }, { passive:true });
  }

  document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    navigate(link.dataset.view);
  }));

  document.addEventListener('click', event => {
    const go = event.target.closest('[data-go]');
    if (go) navigate(go.dataset.go);
    const review = event.target.closest('[data-review-file]');
    if (review) {
      const file = files.find(item => item.id === review.dataset.reviewFile);
      if (file) openReview([file], [file.id]);
    }
  });

  document.addEventListener('change', event => {
    const checkbox = event.target.closest('[data-select-id]');
    if (checkbox) {
      const file = files.find(item => item.id === checkbox.dataset.selectId);
      if (checkbox.checked && file) {
        const selectedFiles = files.filter(item => selected.has(item.id));
        if (selectedFiles.length && selectedFiles[0].source !== file.source) {
          checkbox.checked = false;
          showToast('Review one source at a time.');
          return;
        }
        selected.add(file.id);
      } else if (file) selected.delete(file.id);
      renderList();
      return;
    }
    if (event.target.id === 'select-all') {
      const list = listForView();
      const existing = files.find(file => selected.has(file.id));
      const first = list.find(file => !existing || file.source === existing.source);
      const allowed = first ? list.filter(file => file.source === first.source) : [];
      if (event.target.checked) allowed.forEach(file => selected.add(file.id));
      else list.forEach(file => selected.delete(file.id));
      if (event.target.checked && allowed.length !== list.length) showToast('Selected files from one source. Review the other source separately.');
      renderList();
      return;
    }
    if (event.target.classList.contains('modal-check')) updateReviewSummary();
  });

  els['search-input'].addEventListener('input', renderList);
  els['sort-select'].addEventListener('change', renderList);
  document.getElementById('scan-folder').addEventListener('click', scanDeviceFolder);
  document.getElementById('connect-drive').addEventListener('click', chooseDriveFiles);
  els['folder-picker'].addEventListener('change', event => {
    scanReadOnlyFiles(event.target.files);
    event.target.value = '';
  });
  els['file-picker'].addEventListener('change', event => {
    scanReadOnlyFiles(event.target.files);
    event.target.value = '';
  });
  document.getElementById('clear-scan').addEventListener('click', clearScan);
  document.getElementById('modal-close').addEventListener('click', closeReview);
  document.getElementById('cancel-review').addEventListener('click', closeReview);
  els['confirm-cleanup'].addEventListener('click', confirmCleanup);
  document.getElementById('download-review').addEventListener('click', () => downloadCSV(checkedReviewFiles(), 'drivediet-review.csv'));
  els['review-modal'].addEventListener('click', event => { if (event.target === els['review-modal']) closeReview(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !els['review-modal'].classList.contains('hidden')) closeReview(); });
  document.body.addEventListener('click', event => {
    if (event.target.id === 'review-selected') openReview(files.filter(file => selected.has(file.id)), []);
    if (event.target.id === 'export-selected') downloadCSV(files.filter(file => selected.has(file.id)), 'drivediet-review.csv');
  });

  initMotion();
  renderDashboard();
  navigate(view);
  if (googleConfigured) prepareGooglePicker();
})();
