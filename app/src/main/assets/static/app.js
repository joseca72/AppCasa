const DEFAULT_CONFIG = {
  home: {
    name: 'Mi Casa · Cortijo Costilla',
    zone: 'Maqueda',
    sub: 'Málaga',
    lat: 36.7412,
    lng: -4.5736
  },
  work: {
    name: 'Hasta Málaga Nostrum',
    lat: 36.6854,
    lng: -4.4712
  },
  googleMapsApiKey: ''
};

async function loadConfig() {
  try {
    const res = await fetch('data/config.json', { cache: 'no-store' });
    if (!res.ok) return DEFAULT_CONFIG;
    const data = await res.json();
    return {
      home: { ...DEFAULT_CONFIG.home, ...(data.home || {}) },
      work: { ...DEFAULT_CONFIG.work, ...(data.work || {}) },
      googleMapsApiKey: data.googleMapsApiKey || DEFAULT_CONFIG.googleMapsApiKey
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function weatherInfo(code) {
  if (code === 0) return { text: 'Soleado', icon: '☀️' };
  if (code <= 2) return { text: 'Poco nuboso', icon: '🌤️' };
  if (code === 3) return { text: 'Nublado', icon: '☁️' };
  if (code >= 51 && code <= 67) return { text: 'Lluvia', icon: '🌧️' };
  if (code >= 80 && code <= 82) return { text: 'Chubascos', icon: '🌦️' };
  if (code >= 95) return { text: 'Tormenta', icon: '⛈️' };
  return { text: 'Variable', icon: '🌡️' };
}

async function loadWeather(home) {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${home.lat}&longitude=${home.lng}` +
      `&current=temperature_2m,weather_code,wind_speed_10m` +
      `&daily=temperature_2m_max,temperature_2m_min` +
      `&timezone=Europe%2FMadrid`;

    const res = await fetch(url);
    if (!res.ok) throw new Error('Error Open-Meteo');
    const data = await res.json();

    const code = data.current.weather_code;
    const windSpeed = data.current.wind_speed_10m ?? 0;
    const info = weatherInfo(code);
    const tempNow = Math.round(data.current.temperature_2m);
    const maxTemp = Math.round(data.daily.temperature_2m_max[0]);
    const minTemp = Math.round(data.daily.temperature_2m_min[0]);

    document.getElementById('weather-icon').textContent = info.icon;
    document.getElementById('temp-now').textContent = `${tempNow}°C`;
    document.getElementById('weather-desc').textContent = info.text;
    document.getElementById('temp-range').textContent = `Máx. ${maxTemp}° Mín. ${minTemp}°`;

    applyWeatherScene(code, windSpeed);
  } catch {
    document.getElementById('weather-desc').textContent = 'Sin conexión';
  }
}

function getTrafficMultiplier(date = new Date()) {
  const hour = date.getHours();
  const isWeekday = date.getDay() >= 1 && date.getDay() <= 5;
  if (!isWeekday) return 1.0;
  if ((hour >= 7 && hour <= 9) || (hour >= 14 && hour <= 15) || (hour >= 18 && hour <= 20)) {
    return 1.2;
  }
  return 1.05;
}

async function fetchSingleRoute(fromLat, fromLng, toLat, toLng) {
  const osrmUrl =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${fromLng},${fromLat};${toLng},${toLat}?overview=false`;

  const res = await fetch(osrmUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error('Error OSRM');
  const data = await res.json();
  const route = data.routes && data.routes[0];
  if (!route) throw new Error('Sin ruta');

  const adjustedSeconds = route.duration * getTrafficMultiplier();
  return {
    mins: Math.max(1, Math.round(adjustedSeconds / 60)),
    km: (route.distance / 1000).toFixed(1).replace('.', ',')
  };
}

async function fetchRouteWithTraffic(fromLat, fromLng, toLat, toLng, apiKey = '') {
  if (apiKey) {
    try {
      const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters'
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: fromLat, longitude: fromLng } } },
          destination: { location: { latLng: { latitude: toLat, longitude: toLng } } },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE'
        })
      });

      if (res.ok) {
        const data = await res.json();
        const route = data.routes && data.routes[0];
        if (route && route.duration) {
          const seconds = parseInt(String(route.duration).replace('s', ''), 10);
          return {
            mins: Math.max(1, Math.round(seconds / 60)),
            km: ((route.distanceMeters || 0) / 1000).toFixed(1).replace('.', ',')
          };
        }
      }
    } catch {
      // Si falla Google Routes API, usa OSRM como respaldo
    }
  }

  return fetchSingleRoute(fromLat, fromLng, toLat, toLng);
}

async function loadRoute(home, work, apiKey = '') {
  const toWorkMaps =
    `https://www.google.com/maps/dir/?api=1` +
    `&origin=${home.lat},${home.lng}` +
    `&destination=${work.lat},${work.lng}` +
    `&travelmode=driving`;

  const toHomeMaps =
    `https://www.google.com/maps/dir/?api=1` +
    `&origin=${work.lat},${work.lng}` +
    `&destination=${home.lat},${home.lng}` +
    `&travelmode=driving`;

  const btnToWork = document.getElementById('btn-maps-to-work');
  const btnToHome = document.getElementById('btn-maps-to-home');
  if (btnToWork) btnToWork.href = toWorkMaps;
  if (btnToHome) btnToHome.href = toHomeMaps;

  try {
    const ida = await fetchRouteWithTraffic(home.lat, home.lng, work.lat, work.lng, apiKey);
    document.getElementById('to-work-duration').textContent = `${ida.mins} min`;
    document.getElementById('to-work-distance').textContent = `(${ida.km} km)`;
  } catch {
    document.getElementById('to-work-duration').textContent = '~20 min';
    document.getElementById('to-work-distance').textContent = '(17,3 km)';
  }

  try {
    const vuelta = await fetchRouteWithTraffic(work.lat, work.lng, home.lat, home.lng, apiKey);
    document.getElementById('to-home-duration').textContent = `${vuelta.mins} min`;
    document.getElementById('to-home-distance').textContent = `(${vuelta.km} km)`;
  } catch {
    document.getElementById('to-home-duration').textContent = '~20 min';
    document.getElementById('to-home-distance').textContent = '(17,3 km)';
  }
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanText(html = '') {
  const txt = document.createElement('textarea');
  txt.innerHTML = html;
  return txt.value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatNewsDate(pubDate = '') {
  if (!pubDate) return '';
  const d = new Date(pubDate);
  if (Number.isNaN(d.getTime())) return pubDate.slice(0, 16);
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function extractThumbnail(node, rawDescriptionHtml = '') {
  const mediaEl =
    node.querySelector('content[url]') ||
    node.querySelector('thumbnail[url]') ||
    node.querySelector('enclosure[url]');
  if (mediaEl) {
    const url = mediaEl.getAttribute('url');
    if (url && /^https?:\/\//i.test(url)) return url;
  }

  const imgMatch = rawDescriptionHtml.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch && imgMatch[1] && /^https?:\/\//i.test(imgMatch[1])) {
    return imgMatch[1];
  }

  return '';
}

function parseRssXml(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML no válido');
  const nodes = Array.from(doc.querySelectorAll('item')).slice(0, 5);
  return nodes.map((node) => {
    const rawDesc = node.querySelector('description')?.textContent || '';
    return {
      title: node.querySelector('title')?.textContent?.trim() || 'Sin titular',
      link: node.querySelector('link')?.textContent?.trim() || '#',
      pubDate: node.querySelector('pubDate')?.textContent?.trim() || '',
      description: cleanText(rawDesc),
      thumbnail: extractThumbnail(node, rawDesc)
    };
  });
}

async function fetchNewsItems(rssRaw) {
  if (window.AndroidBridge && typeof window.AndroidBridge.fetchNewsXml === 'function') {
    const rawXml = await new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(window.AndroidBridge.fetchNewsXml(rssRaw));
        } catch (e) {
          reject(e);
        }
      }, 0);
    });

    if (rawXml && String(rawXml).startsWith('ERROR:')) {
      throw new Error(String(rawXml).replace(/^ERROR:\s*/, ''));
    }
    if (rawXml) {
      return parseRssXml(String(rawXml));
    }
  }

  const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(rssRaw)}`;
  const res = await fetch(proxyUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseRssXml(await res.text());
}

async function enrichItemsWithOgImages(items) {
  if (!window.AndroidBridge || typeof window.AndroidBridge.fetchOgImage !== 'function') {
    return items;
  }

  return Promise.all(
    items.map(async (item) => {
      if (item.thumbnail || !item.link || item.link === '#') return item;

      const ogImg = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(''), 2600);
        setTimeout(() => {
          try {
            const img = window.AndroidBridge.fetchOgImage(item.link) || '';
            clearTimeout(timer);
            resolve(/^https?:\/\//i.test(img) ? img : '');
          } catch {
            clearTimeout(timer);
            resolve('');
          }
        }, 0);
      });

      return { ...item, thumbnail: ogImg };
    })
  );
}

async function loadNews() {
  const container = document.getElementById('news-list');
  const feeds = [
    'https://www.malagahoy.es/rss/malaga/',
    'https://www.laopiniondemalaga.es/rss/section/2903',
    'https://news.google.com/rss/search?q=Maqueda+OR+Campanillas+M%C3%A1laga&hl=es&gl=ES&ceid=ES:es'
  ];

  try {
    let items = [];
    for (const feedUrl of feeds) {
      try {
        const fetched = await fetchNewsItems(feedUrl);
        if (fetched && fetched.length) {
          items = fetched.slice(0, 5);
          break;
        }
      } catch {
        // Probar siguiente feed
      }
    }

    if (!items.length) {
      container.innerHTML = '<div class="news-card muted">Sin noticias recientes en la zona.</div>';
      return;
    }

    container.innerHTML = items
      .map((item) => {
        const safeTitle = escapeHtml(item.title);
        const safeDesc = escapeHtml(item.description);
        const safeLink = escapeHtml(item.link);
        const dateLabel = escapeHtml(formatNewsDate(item.pubDate));
        const thumbHtml = item.thumbnail
          ? `<img class="news-thumb" src="${escapeHtml(item.thumbnail)}" alt="" loading="lazy" />`
          : '';

        return `<a class="news-card" href="${safeLink}" target="_blank" rel="noopener noreferrer">
          ${thumbHtml}
          <div class="news-body">
            <div class="news-headline">${safeTitle}</div>
            ${safeDesc ? `<div class="news-snippet">${safeDesc}</div>` : ''}
            ${dateLabel ? `<div class="news-date">📅 ${dateLabel}</div>` : ''}
          </div>
          <span class="chevron">›</span>
        </a>`;
      })
      .join('');
  } catch (err) {
    const msg = escapeHtml(err && err.message ? err.message : 'Error de red');
    container.innerHTML = `<div class="news-card muted">No se pudieron cargar las noticias (${msg}).</div>`;
  }
}

async function initDashboard() {
  const cfg = await loadConfig();
  document.getElementById('zone-name').textContent = cfg.home.zone;
  document.getElementById('zone-sub').textContent = cfg.home.sub;
  document.getElementById('work-name').textContent = cfg.work.name.replace(/^Hasta\s+/i, '');

  loadWeather(cfg.home);
  loadNews();

  if (window.routeRefreshTimer) clearInterval(window.routeRefreshTimer);
  loadRoute(cfg.home, cfg.work, cfg.googleMapsApiKey || '');
  window.routeRefreshTimer = setInterval(() => {
    loadRoute(cfg.home, cfg.work, cfg.googleMapsApiKey || '');
  }, 5 * 60 * 1000);
}

document.getElementById('btn-refresh')?.addEventListener('click', () => initDashboard());
document.getElementById('btn-dgt')?.addEventListener('click', () => {
  window.open('https://infocar.dgt.es/etraffic/', '_blank', 'noopener,noreferrer');
});

initDashboard();

let cachedWeeklyForecast = null;

function applyWeatherScene(weatherCode, windSpeed = 0) {
  const hero = document.querySelector('.hero');
  const fx = document.getElementById('weather-fx');
  if (!hero || !fx) return;

  fx.innerHTML = '';

  const isRain = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(Number(weatherCode));
  const isWind = !isRain && Number(windSpeed) >= 22;
  const isSunny = !isRain && !isWind && [0, 1].includes(Number(weatherCode));

  if (isRain) {
    hero.dataset.weather = 'rain';
    for (let i = 0; i < 26; i++) {
      const drop = document.createElement('span');
      drop.className = 'rain-drop';
      drop.style.left = `${(i * 3.9) % 100}%`;
      drop.style.animationDuration = `${0.65 + (i % 5) * 0.14}s`;
      drop.style.animationDelay = `${(i % 7) * 0.12}s`;
      fx.appendChild(drop);
    }
  } else if (isWind) {
    hero.dataset.weather = 'wind';
  } else if (isSunny) {
    hero.dataset.weather = 'sunny';
  } else {
    hero.dataset.weather = 'cloudy';
  }
}

function formatDayLabel(isoDate, index) {
  if (index === 0) return 'Hoy';
  if (index === 1) return 'Mañana';
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
}

function weatherIconFromCode(code) {
  const c = Number(code);
  if (c === 0) return '☀️';
  if ([1, 2].includes(c)) return '⛅';
  if (c === 3) return '☁️';
  if ([45, 48].includes(c)) return '🌫️';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return '🌧️';
  if ([95, 96, 99].includes(c)) return '⛈️';
  return '🌤️';
}

function weatherDescFromCode(code) {
  const c = Number(code);
  if (c === 0) return 'Soleado';
  if (c === 1) return 'Poco nuboso';
  if (c === 2) return 'Intervalos nubosos';
  if (c === 3) return 'Nublado';
  if ([45, 48].includes(c)) return 'Niebla';
  if ([51, 53, 55, 61, 80].includes(c)) return 'Lluvia débil';
  if ([63, 65, 81, 82].includes(c)) return 'Lluvia';
  if ([95, 96, 99].includes(c)) return 'Tormenta';
  return 'Variable';
}

async function fetchWeeklyForecast() {
  if (cachedWeeklyForecast) return cachedWeeklyForecast;

  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=36.7412&longitude=-4.5736' +
    '&current=temperature_2m,weather_code,wind_speed_10m' +
    '&daily=weathercode,temperature_2m_max,temperature_2m_min,windspeed_10m_max' +
    '&timezone=Europe%2FMadrid';

  const res = await fetch(url);
  if (!res.ok) throw new Error('Error al consultar previsión');
  const data = await res.json();

  if (data.current) {
    applyWeatherScene(data.current.weather_code, data.current.wind_speed_10m ?? 0);
  }

  const days = (data.daily?.time || []).map((date, idx) => ({
    date,
    label: formatDayLabel(date, idx),
    code: data.daily.weathercode?.[idx] ?? 0,
    max: Math.round(data.daily.temperature_2m_max?.[idx] ?? 0),
    min: Math.round(data.daily.temperature_2m_min?.[idx] ?? 0),
    wind: Math.round(data.daily.windspeed_10m_max?.[idx] ?? 0)
  }));

  cachedWeeklyForecast = days;
  return days;
}

async function openWeeklyWeather() {
  const modal = document.getElementById('weekly-modal');
  const list = document.getElementById('weekly-list');
  if (!modal || !list) return;

  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  list.innerHTML = '<div class="weekly-row muted">Cargando previsión semanal...</div>';

  try {
    const days = await fetchWeeklyForecast();
    list.innerHTML = days
      .map((d) => {
        const windTag = d.wind >= 22 ? ` · 💨 ${d.wind} km/h` : '';
        return `<div class="weekly-row">
          <div class="weekly-day">${escapeHtml(d.label)}</div>
          <div class="weekly-cond">
            <span>${weatherIconFromCode(d.code)}</span>
            <span>${escapeHtml(weatherDescFromCode(d.code))}${escapeHtml(windTag)}</span>
          </div>
          <div class="weekly-temps">${d.max}° / ${d.min}°</div>
        </div>`;
      })
      .join('');
  } catch {
    list.innerHTML = '<div class="weekly-row muted">No se pudo cargar la previsión semanal.</div>';
  }
}

function closeWeeklyWeather() {
  const modal = document.getElementById('weekly-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden', 'true');
}

const OTA_VERSION_URL =
  'https://raw.githubusercontent.com/joseca72/AppCasa/main/version.json';
const OTA_RAW_BASE =
  'https://raw.githubusercontent.com/joseca72/AppCasa/main/';
const LOCAL_VERSION_KEY = 'appcasa_ota_version';

function getCurrentAppVersion() {
  const saved = Number(localStorage.getItem(LOCAL_VERSION_KEY) || '1');
  return Number.isFinite(saved) ? saved : 1;
}

function showUpdatePrompt(remoteInfo, onAccept) {
  let banner = document.getElementById('ota-update-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'ota-update-banner';
    banner.style.cssText = [
      'position:fixed',
      'left:16px',
      'right:16px',
      'bottom:18px',
      'z-index:60',
      'padding:16px',
      'border-radius:22px',
      'background:rgba(10,36,88,0.96)',
      'border:1px solid rgba(255,255,255,0.38)',
      'box-shadow:0 14px 34px rgba(0,10,32,0.55)',
      'color:#fff',
      'display:flex',
      'flex-direction:column',
      'gap:10px'
    ].join(';');
    document.body.appendChild(banner);
  }

  const notesText = remoteInfo.notes ? escapeHtml(remoteInfo.notes) : 'Hay mejoras disponibles.';
  banner.innerHTML = `
    <div style="font-weight:700;font-size:15px;">Nueva versión disponible (${escapeHtml(String(remoteInfo.versionName || remoteInfo.version))})</div>
    <div style="font-size:13px;color:rgba(255,255,255,0.84);">${notesText}</div>
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:4px;">
      <button id="ota-btn-later" style="padding:8px 14px;border-radius:14px;border:1px solid rgba(255,255,255,0.28);background:transparent;color:#fff;cursor:pointer;">Más tarde</button>
      <button id="ota-btn-now" style="padding:8px 16px;border-radius:14px;border:none;background:#3b82f6;color:#fff;font-weight:700;cursor:pointer;">Actualizar</button>
    </div>
  `;

  banner.querySelector('#ota-btn-later')?.addEventListener('click', () => {
    banner.remove();
  });

  banner.querySelector('#ota-btn-now')?.addEventListener('click', async () => {
    const btnNow = banner.querySelector('#ota-btn-now');
    if (btnNow) {
      btnNow.disabled = true;
      btnNow.textContent = 'Actualizando...';
    }
    const ok = await onAccept();
    if (ok) {
      banner.remove();
    } else if (btnNow) {
      btnNow.disabled = false;
      btnNow.textContent = 'Actualizar';
    }
  });
}

async function checkForOtaUpdate() {
  try {
    const res = await fetch(`${OTA_VERSION_URL}?t=${Date.now()}`, {
      cache: 'no-store'
    });
    if (!res.ok) return;

    const remote = await res.json();
    const remoteVersion = Number(remote.version || 0);
    const currentVersion = getCurrentAppVersion();

    if (remoteVersion > currentVersion) {
      showUpdatePrompt(remote, async () => {
        try {
          if (window.AndroidBridge && typeof window.AndroidBridge.downloadOtaFiles === 'function') {
            const result = window.AndroidBridge.downloadOtaFiles(JSON.stringify(remote));
            if (typeof result === 'string' && result.startsWith('ERROR:')) {
              console.error('Error en downloadOtaFiles:', result);
              return false;
            }
          }
        } catch (err) {
          console.error('Error descargando OTA:', err);
          return false;
        }

        localStorage.setItem(LOCAL_VERSION_KEY, String(remoteVersion));
        window.location.reload();
        return true;
      });
    }
  } catch {
    // Sin conexión o sin cambios: no interrumpe el uso normal
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const weatherHero = document.querySelector('.weather-hero');
  const closeBtn = document.getElementById('btn-close-weekly');
  const backdrop = document.getElementById('weekly-backdrop');

  if (weatherHero) {
    weatherHero.addEventListener('click', openWeeklyWeather);
  }
  if (closeBtn) {
    closeBtn.addEventListener('click', closeWeeklyWeather);
  }
  if (backdrop) {
    backdrop.addEventListener('click', closeWeeklyWeather);
  }

  applyDayPeriod();
  setInterval(applyDayPeriod, 15 * 60 * 1000);

  checkForOtaUpdate();
});

function getDayPeriod(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 7 && hour < 18) return 'morning';
  if (hour >= 18 && hour < 21) return 'sunset';
  return 'night';
}

function applyDayPeriod() {
  const hero = document.querySelector('.hero');
  if (!hero) return;
  hero.dataset.period = getDayPeriod();
}
