/* app.js
   Loads local businesses.json, filters by name/category, shows only open businesses,
   updates results list and Leaflet map with markers.
*/

let map;
let markers = [];
let businesses = [];
let activeMarker = null;
let userMarker = null;
let userLocation = null; // {lat, lng}
let nearActive = false;
let radiusKm = null; // null = all
let markerGroup = null; // Leaflet marker cluster group

// Initialize Leaflet map
function initMap() {
  // Nairobi center
  const center = [-1.2921, 36.8219];
  
  map = L.map('map').setView(center, 13);
  
  // Add OpenStreetMap tiles
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19
  }).addTo(map);

  // After map is ready, load business data and wire UI
  loadBusinesses();

  // Wire locate button
  const locateBtn = document.getElementById('locateBtn');
  if (locateBtn) {
    if (!('geolocation' in navigator)) {
      locateBtn.disabled = true;
      locateBtn.title = 'Geolocation not supported by your browser';
    } else {
      locateBtn.addEventListener('click', () => {
        locateBtn.disabled = true;
        locateBtn.textContent = 'Locating…';
        locateMe().finally(() => {
          locateBtn.disabled = false;
          locateBtn.textContent = '📍 Locate me';
        });
      });
    }
  }
}

async function loadBusinesses() {
  toggleLoading(true);
  try {
    const res = await fetch('businesses.json');
    businesses = await res.json();
  } catch (err) {
    console.error('Failed to load businesses.json', err);
    document.getElementById('results').innerHTML = '<li class="no-results">Failed to load data.</li>';
    toggleLoading(false);
    return;
  }

  populateCategorySelect(businesses);
  populateFilterTags(businesses);

  // Wire search UI with debounce
  const searchEl = document.getElementById('searchInput');
  searchEl.addEventListener('input', debounce(filterAndRender, 250));
  document.getElementById('categorySelect').addEventListener('change', filterAndRender);
  const nearBtn = document.getElementById('nearBtn');
  if (nearBtn) {
    nearBtn.addEventListener('click', async () => {
      // toggle near mode
      nearActive = !nearActive;
      nearBtn.classList.toggle('active', nearActive);
      if (nearActive) {
        // ensure we have user location
        try {
          await locateMe();
          // store user location
          if (userMarker) {
            const latlng = userMarker.getLatLng();
            userLocation = { lat: latlng.lat, lng: latlng.lng };
          }
        } catch (e) {
          // failed to get location; turn off near mode
          nearActive = false;
          nearBtn.classList.remove('active');
        }
      }
      filterAndRender();
    });
  }
    // radius select
    const radiusSelect = document.getElementById('radiusSelect');
    if (radiusSelect) {
      radiusSelect.addEventListener('change', async () => {
        const val = radiusSelect.value;
        if (val === 'all') {
          radiusKm = null;
        } else {
          radiusKm = parseFloat(val);
          // make sure we have user location
          if (!userLocation) {
            try {
              await locateMe();
              // userLocation will be set by locateMe
            } catch (e) {
              alert('Location is required for the radius filter. Radius has been reset.');
              radiusSelect.value = 'all';
              radiusKm = null;
              return;
            }
          }
        }
        filterAndRender();
      });
    }

  // Initial render
  filterAndRender();
  toggleLoading(false);
}

function populateCategorySelect(data) {
  const select = document.getElementById('categorySelect');
  const categories = Array.from(new Set(data.map(b => b.category))).sort();
  categories.forEach(cat => {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    select.appendChild(opt);
  });
}

function populateFilterTags(data) {
  const wrap = document.getElementById('filterTags');
  if (!wrap) return;
  wrap.innerHTML = '';
  const categories = Array.from(new Set(data.map(b => b.category))).sort();
  categories.forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-tag';
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      // toggle active state
      const active = btn.classList.toggle('active');
      const select = document.getElementById('categorySelect');
      if (active) {
        // deactivate other tags
        document.querySelectorAll('.filter-tag').forEach(t => { if (t !== btn) t.classList.remove('active'); });
        select.value = cat;
      } else {
        select.value = '';
      }
      filterAndRender();
    });
    wrap.appendChild(btn);
  });
}

// debounce helper
function debounce(fn, wait) {
  let t;
  return function(...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), wait);
  };
}

function toggleLoading(active) {
  const el = document.getElementById('loadingIndicator');
  if (!el) return;
  el.classList.toggle('active', !!active);
}

async function filterAndRender() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const category = document.getElementById('categorySelect').value;

  let filtered = businesses.filter(b => {
    if (!isCurrentlyOpen(b)) return false; // only show open businesses (time-aware)
    const matchesQuery = q === '' || b.name.toLowerCase().includes(q) || b.category.toLowerCase().includes(q);
    const matchesCategory = category === '' || b.category === category;
    return matchesQuery && matchesCategory;
  });

  // compute distances if we need them (nearActive or radius filter)
  const needDistance = nearActive || (radiusKm != null);
  if (needDistance) {
    // ensure we have userLocation — if not, attempt to get it
    if (!userLocation) {
      try {
        await locateMe();
      } catch (e) {
        // user denied or error — clear distance-based options
        nearActive = false;
        radiusKm = null;
        const nearBtn = document.getElementById('nearBtn'); if (nearBtn) nearBtn.classList.remove('active');
        const radiusSelect = document.getElementById('radiusSelect'); if (radiusSelect) radiusSelect.value = 'all';
      }
    }
    if (userLocation) {
      filtered.forEach(b => {
        b._distance = distanceMeters(userLocation.lat, userLocation.lng, b.lat, b.lng);
      });
      // if radius filter is active, filter by it
      if (radiusKm != null) {
        filtered = filtered.filter(b => (b._distance || Infinity) <= radiusKm * 1000);
      }
      // if nearActive, sort by distance
      if (nearActive) filtered.sort((a, b) => (a._distance || 0) - (b._distance || 0));
    }
  } else {
    // clear any previous distance values
    filtered.forEach(b => { delete b._distance; });
  }

  renderResults(filtered);
  updateMapMarkers(filtered);
}

function renderResults(list) {
  const el = document.getElementById('results');
  el.innerHTML = '';
  const counts = document.getElementById('counts');
  counts.textContent = `${list.length} open business${list.length !== 1 ? 'es' : ''} found in Kenya`;

  if (list.length === 0) {
    el.innerHTML = '<li class="no-results">No open businesses match your search.</li>';
    return;
  }

  list.forEach(b => {
    const li = document.createElement('li');
    li.className = 'result-item';
    li.tabIndex = 0;

    if (b.image) {
      const img = document.createElement('img');
      img.src = b.image;
      img.alt = b.name;
      img.style.width = '100%';
      img.style.height = '120px';
      img.style.objectFit = 'cover';
      img.style.borderRadius = '8px';
      img.style.marginBottom = '1rem';
      li.appendChild(img);
    }

    const h = document.createElement('h3');
    h.textContent = b.name;
  // status badge
  const status = document.createElement('span');
  const openNow = isCurrentlyOpen(b);
  status.className = 'status-badge ' + (openNow ? 'status-open' : 'status-closed');
  status.textContent = openNow ? 'Open now' : 'Closed';
  const titleWrap = document.createElement('div');
  titleWrap.style.display = 'flex';
  titleWrap.style.justifyContent = 'space-between';
  titleWrap.style.alignItems = 'center';
  titleWrap.appendChild(h);
  titleWrap.appendChild(status);
  li.appendChild(titleWrap);

    const p = document.createElement('p');
    p.textContent = b.address;
    li.appendChild(p);

    const meta = document.createElement('div');
    meta.className = 'result-meta';
    
    const category = document.createElement('span');
    category.textContent = b.category;
    meta.appendChild(category);
    
    if (b._distance != null) {
      const km = (b._distance / 1000).toFixed(1);
      const dspan = document.createElement('span');
      dspan.textContent = `${km} km`;
      meta.appendChild(dspan);
    }
    
    if (b.rating) {
      const rating = document.createElement('span');
      rating.innerHTML = '★'.repeat(Math.floor(b.rating)) + 
        (b.rating % 1 > 0 ? '½' : '') +
        '☆'.repeat(Math.max(0, 5 - Math.ceil(b.rating)));
      rating.style.color = '#fbb03b';
      meta.appendChild(rating);
    }
    
    if (b.hours) {
      const hours = document.createElement('span');
      hours.textContent = b.hours;
      meta.appendChild(hours);
    }
    
  li.appendChild(meta);

    // contact links (phone and website)
    if (b.phone || b.website) {
      const contact = document.createElement('div');
      contact.className = 'result-contact';
      contact.style.marginTop = '8px';
      if (b.phone) {
        const phoneLink = document.createElement('a');
        phoneLink.href = `tel:${b.phone}`;
        phoneLink.textContent = b.phone;
        phoneLink.style.color = '#2b7cff';
        phoneLink.style.marginRight = '12px';
        contact.appendChild(phoneLink);
      }
      if (b.website) {
        const site = document.createElement('a');
        site.href = b.website;
        site.target = '_blank';
        site.rel = 'noopener noreferrer';
        site.textContent = 'Website';
        site.style.color = '#2b7cff';
        contact.appendChild(site);
      }
      li.appendChild(contact);
    }

    li.addEventListener('click', () => {
      // center map on this business and open its popup
      if (!map) return;
      const mEntry = markers.find(mk => mk.marker && mk.businessId === b.id);
      if (markerGroup && mEntry && mEntry.marker && typeof markerGroup.zoomToShowLayer === 'function') {
        // cluster is active: ask the cluster group to reveal the marker and open its popup
        markerGroup.zoomToShowLayer(mEntry.marker, () => {
          mEntry.marker.openPopup();
        });
        map.panTo([b.lat, b.lng]);
      } else {
        map.panTo([b.lat, b.lng]);
        map.setZoom(16);
        if (mEntry && mEntry.marker) mEntry.marker.openPopup();
      }
    });

    el.appendChild(li);
  });
}

function clearMarkers() {
  // Prefer clearing the cluster group if present
  if (markerGroup) {
    try { markerGroup.clearLayers(); } catch (e) { /* ignore */ }
    try { map.removeLayer(markerGroup); } catch (e) { /* ignore */ }
    markerGroup = null;
  } else {
    markers.forEach(m => { if (m.marker) m.marker.remove(); });
  }
  markers = [];
}

async function locateMe() {
  if (!('geolocation' in navigator)) {
    alert('Geolocation is not available in your browser.');
    return;
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition((pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = pos.coords.accuracy;

  // save user location for distance calculations
  userLocation = { lat, lng };

      // create or move user marker
      if (userMarker) {
        userMarker.setLatLng([lat, lng]);
      } else {
        userMarker = L.circleMarker([lat, lng], { radius: 8, color: '#2b7cff', fillColor: '#2b7cff', fillOpacity: 0.9 }).addTo(map);
        userMarker.bindPopup('You are here');
      }

      // show accuracy circle (optional)
      if (userMarker.accuracyCircle) {
        userMarker.accuracyCircle.setLatLng([lat, lng]);
        userMarker.accuracyCircle.setRadius(accuracy);
      } else {
        userMarker.accuracyCircle = L.circle([lat, lng], { radius: accuracy, color: '#2b7cff', opacity: 0.15 }).addTo(map);
      }

      map.setView([lat, lng], 14);
      userMarker.openPopup();
      resolve();
    }, (err) => {
      console.error('Geolocation error', err);
      alert('Unable to retrieve your location: ' + (err.message || err.code));
      reject(err);
    }, { enableHighAccuracy: true, timeout: 10000 });
  });
}

function updateMapMarkers(list) {
  if (!map) return;
  clearMarkers();

  if (list.length === 0) {
    map.setView([-1.2921, 36.8219], 13);
    return;
  }

  const bounds = [];

  list.forEach(b => {
    if (typeof b.lat !== 'number' || typeof b.lng !== 'number') return;
    
    const marker = L.marker([b.lat, b.lng], {
      title: b.name,
      riseOnHover: true
    });

    const content = `
      <div style="min-width:200px">
        ${b.image ? `<img src="${escapeHtml(b.image)}" style="width:100%;height:100px;object-fit:cover;border-radius:4px;margin-bottom:8px;">` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="font-size:16px">${escapeHtml(b.name)}</strong>
          <span class="status-badge ${isCurrentlyOpen(b) ? 'status-open' : 'status-closed'}">${isCurrentlyOpen(b) ? 'Open now' : 'Closed'}</span>
        </div>
        <div style="color:#666;margin:4px 0">${escapeHtml(b.address)}</div>
        <div style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:#666;margin-top:8px">
          <div style="display:flex;gap:8px;align-items:center">
            <span>${escapeHtml(b.category)}</span>
            ${b.rating ? `<span style="color:#fbb03b">★ ${b.rating}</span>` : ''}
            ${b.hours ? `<span>${escapeHtml(b.hours)}</span>` : ''}
          </div>
          ${b._distance != null ? `<div style="font-weight:600;color:#333">${(b._distance/1000).toFixed(1)} km away</div>` : ''}
          ${b.phone ? `<div style="margin-top:6px"><a href="tel:${escapeHtml(b.phone)}" style="color:#2b7cff;text-decoration:none;font-weight:600">${escapeHtml(b.phone)}</a></div>` : ''}
          ${b.website ? `<div><a href="${escapeHtml(b.website)}" target="_blank" rel="noopener noreferrer" style="color:#2b7cff">Website</a></div>` : ''}
        </div>
      </div>
    `;
    
    marker.bindPopup(content);
    marker.on('click', () => { marker.openPopup(); });

    // add to cluster group if available
    if (!markerGroup) markerGroup = L.markerClusterGroup();
    markerGroup.addLayer(marker);
    markers.push({ marker, businessId: b.id });
    bounds.push([b.lat, b.lng]);
  });

  if (markerGroup) {
    markerGroup.addTo(map);
  }

  if (bounds.length > 0) {
    map.fitBounds(bounds, { padding: [50, 50] });
  }
}

// Haversine distance in meters
function distanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = v => v * Math.PI / 180;
  const R = 6371000; // earth meters
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"}[c];
  });
}

// Parse hours strings like "7:00 AM - 10:00 PM" or "7 AM - 9 PM" or "Open 24 hours"
function parseHoursRange(hoursStr) {
  if (!hoursStr || typeof hoursStr !== 'string') return null;
  const s = hoursStr.toLowerCase();
  if (s.includes('24') || s.includes('24/7') || s.includes('open 24')) {
    return { alwaysOpen: true };
  }

  // match patterns like '7:00 AM - 10:00 PM' or '7 AM - 9 PM'
  const m = hoursStr.match(/(\d{1,2}(?::\d{2})?\s*[ap]m)\s*-\s*(\d{1,2}(?::\d{2})?\s*[ap]m)/i);
  if (!m) return null;
  const start = timeStrToMinutes(m[1]);
  const end = timeStrToMinutes(m[2]);
  if (start == null || end == null) return null;
  return { start, end };
}

// Given a business object, determine the hours applicable for today.
// Supports hours as a string (daily) or an object mapping day/ranges to strings.
function getParsedHoursForToday(b) {
  if (!b || b.hours == null) return null;
  // if hours is a string, parse it directly
  if (typeof b.hours === 'string') return parseHoursRange(b.hours);

  if (typeof b.hours === 'object') {
    // normalize today's day name in short and full forms
    const dayNames = ['sun','mon','tue','wed','thu','fri','sat'];
    const fullNames = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
    const now = new Date();
    // compute Kenya weekday considering EAT shift
    const utc = now.getUTCHours();
    // we only need the day index in EAT: compute EAT date
    const eatDate = new Date(now.getTime() + 3*60*60*1000);
    const todayIndex = eatDate.getDay(); // 0..6 (Sun..Sat)
    const todayShort = dayNames[todayIndex];
    const todayFull = fullNames[todayIndex];

    // helper to check a key for match
    const keyMatchesToday = (key) => {
      if (!key) return false;
      const k = key.trim().toLowerCase();
      if (k === 'daily' || k === 'everyday' || k === 'all') return true;
      if (k === todayShort || k === todayFull) return true;
      // comma-separated list
      if (k.includes(',')) {
        const parts = k.split(',').map(p => p.trim());
        if (parts.includes(todayShort) || parts.includes(todayFull)) return true;
      }
      // range like mon-fri
      if (k.includes('-')) {
        const parts = k.split('-').map(p => p.trim());
        if (parts.length === 2) {
          const start = parts[0].slice(0,3);
          const end = parts[1].slice(0,3);
          const idxStart = dayNames.indexOf(start);
          const idxEnd = dayNames.indexOf(end);
          if (idxStart === -1 || idxEnd === -1) return false;
          if (idxStart <= idxEnd) {
            return todayIndex >= idxStart && todayIndex <= idxEnd;
          } else {
            // wrap-around (e.g., fri-mon)
            return todayIndex >= idxStart || todayIndex <= idxEnd;
          }
        }
      }
      return false;
    };

    // try to find a matching key
    for (const k of Object.keys(b.hours)) {
      if (keyMatchesToday(k)) {
        const val = b.hours[k];
        if (!val) return null;
        if (typeof val === 'string') {
          // handle explicit 'closed'
          if (val.trim().toLowerCase().includes('closed')) return null;
          return parseHoursRange(val);
        }
      }
    }

    // fallback: if there's a 'daily' or 'all' key
    if (b.hours.daily) {
      return parseHoursRange(b.hours.daily);
    }
    if (b.hours.all) {
      return parseHoursRange(b.hours.all);
    }
  }

  return null;
}

function timeStrToMinutes(t) {
  if (!t) return null;
  const m = t.trim().toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*([ap]m)/);
  if (!m) return null;
  let hh = parseInt(m[1], 10);
  const mm = m[2] ? parseInt(m[2],10) : 0;
  const ampm = m[3];
  if (ampm === 'pm' && hh !== 12) hh += 12;
  if (ampm === 'am' && hh === 12) hh = 0;
  return hh * 60 + mm;
}

// Get current time in Kenya (EAT, UTC+3) as minutes since midnight
function currentEATMinutes() {
  const now = new Date();
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const eat = (utcMinutes + 3 * 60) % 1440;
  return eat;
}

function isCurrentlyOpen(b) {
  // Prefer explicit hours field when provided
  if (b.hours) {
    // get parsed hours specifically for today
    const parsed = getParsedHoursForToday(b);
    if (!parsed) {
      // if we can't parse or today's entry is 'Closed', fallback to boolean 'open' if present
      return b.open === undefined ? true : !!b.open;
    }
    if (parsed.alwaysOpen) return true;
    const now = currentEATMinutes();
    const start = parsed.start;
    const end = parsed.end;
    if (start === end) return true; // edge case
    if (start < end) {
      return now >= start && now < end;
    } else {
      // overnight (e.g., 8:00 PM - 2:00 AM)
      return now >= start || now < end;
    }
  }

  // fallback to static open flag (if missing, assume open)
  return b.open === undefined ? true : !!b.open;
}

// Initialize map after DOM is loaded
document.addEventListener('DOMContentLoaded', initMap);
