/*
 * Azwetna Platform - Core Application Logic (v5.5)
 * Designed & Developed by: Webify Solutions © 2026
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, getDocs, getDoc, addDoc, query, where, serverTimestamp, doc, updateDoc, setDoc, increment
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-analytics.js";

const TELEGRAM_PROXY_URL = "https://azwetna-alerts.ghamdy82.workers.dev";
const DEFAULT_AVATAR_SVG = "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2364748b'%3E%3Ccircle cx='12' cy='8' r='4'/%3E%3Cpath d='M4 20c0-4 3.6-7 8-7s8 3 8 7'/%3E%3C/svg%3E";

async function sendTelegramAlert(text) {
  if (!TELEGRAM_PROXY_URL) return;
  try {
    await fetch(TELEGRAM_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text })
    });
  } catch (_) {}
}

const firebaseConfig = {
  apiKey: "AIzaSyB76NcdVQTSUIYxeBsXh9ojeTMWg9L5mt8",
  authDomain: "azwetna.firebaseapp.com",
  projectId: "azwetna",
  storageBucket: "azwetna.firebasestorage.app",
  messagingSenderId: "1029926764111",
  appId: "1:1029926764111:web:91ad2c45165c86e5fc743a",
  measurementId: "G-JN3ERLW46Y"
};

const app = initializeApp(firebaseConfig);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

isAnalyticsSupported().then((ok) => {
  if (ok) {
    try { getAnalytics(app); } catch (_) {}
  }
}).catch(() => {});

// =========================================================================
// 0. أدوات مساعدة للأمان (XSS) والترجمة والإشعارات والنسخ
// =========================================================================
function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function t(key, fallback) {
  return typeof window.tAz === 'function' ? window.tAz(key, fallback) : (fallback || key);
}

function catLabel(name) {
  return typeof window.translateCatName === 'function' ? window.translateCatName(name) : (name || '');
}

function areaLabel(area) {
  return typeof window.translateAreaText === 'function' ? window.translateAreaText(area) : (area || '');
}

function commonLabel(text) {
  return typeof window.translateCommonText === 'function' ? window.translateCommonText(text) : (text || '');
}

function nameLabel(name) {
  return typeof window.translateNameText === 'function' ? window.translateNameText(name) : (name || '');
}

// =========================================================================
// 0.5 مدير النوافذ مع زر الرجوع في الموبايل (History API Modal Stack)
// =========================================================================
const CLASS_MODALS = new Set(['workerDetailsModal', 'profileModalOverlay', 'moreMenuModal']);
const openModalStack = [];
let suppressPopCount = 0;

function hideModalElement(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (CLASS_MODALS.has(id)) el.classList.remove('active');
  else el.style.display = 'none';
  if (id === 'workerDetailsModal') openDetailWorkerId = null;
}

function showModalElement(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (CLASS_MODALS.has(id)) el.classList.add('active');
  else el.style.display = 'flex';
}

window.openAzModal = function(id) {
  showModalElement(id);
  const existingIdx = openModalStack.indexOf(id);
  if (existingIdx !== -1) {
    openModalStack.splice(existingIdx, 1);
    openModalStack.push(id);
    try { window.history.replaceState({ azModal: id }, ''); } catch (_) {}
    return;
  }
  openModalStack.push(id);
  try {
    window.history.pushState({ azModal: id }, '');
  } catch (_) {}
};

window.switchAzModal = function(fromId, toId) {
  hideModalElement(fromId);
  const fromIdx = openModalStack.lastIndexOf(fromId);
  if (fromIdx !== -1) openModalStack.splice(fromIdx, 1);
  showModalElement(toId);
  const toIdx = openModalStack.indexOf(toId);
  if (toIdx !== -1) openModalStack.splice(toIdx, 1);
  openModalStack.push(toId);
  try {
    window.history.replaceState({ azModal: toId }, '');
  } catch (_) {}
};

window.closeAzModal = function(id, fromPopstate = false) {
  hideModalElement(id);
  const idx = openModalStack.lastIndexOf(id);
  if (idx !== -1) openModalStack.splice(idx, 1);
  if (!fromPopstate && window.history.state && window.history.state.azModal === id) {
    suppressPopCount += 1;
    try { window.history.back(); } catch (_) { suppressPopCount = Math.max(0, suppressPopCount - 1); }
  }
};

window.addEventListener('popstate', () => {
  if (suppressPopCount > 0) {
    suppressPopCount -= 1;
    return;
  }
  if (openModalStack.length > 0) {
    const topId = openModalStack.pop();
    hideModalElement(topId);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openModalStack.length > 0) {
    window.closeAzModal(openModalStack[openModalStack.length - 1], false);
  }
});

let toastTimer = null;
function showToast(msg, duration = 3000) {
  const el = document.getElementById('azToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), duration);
}

async function copyToClipboard(text) {
  if (!text) return false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

// =========================================================================
// 1. الحالة العامة + إحصائيات الزوار + تسجيل البحث الفارغ
// =========================================================================
let allWorkers = [];
let allCategories = [];
let promoBanners = [];
let currentCategory = "all";
let currentAreaFilter = "all";
let currentUser = null;
let pendingAction = null;
let openDetailWorkerId = null;
const PAGE_SIZE = 12;
let visibleCount = PAGE_SIZE;
const cardImageCache = new Map();

async function trackVisitOncePerSession() {
  try {
    if (sessionStorage.getItem('az_visit_logged_v5') === '1') return;
    sessionStorage.setItem('az_visit_logged_v5', '1');
    const now = new Date();
    const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const isMobile = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
    await setDoc(doc(db, 'analytics', 'summary'), {
      totalVisits: increment(1),
      [isMobile ? 'mobileVisits' : 'desktopVisits']: increment(1),
      [`daily_${dayKey}`]: increment(1),
      lastVisitAt: serverTimestamp()
    }, { merge: true });
  } catch (_) {}
}

function classifyMainRegion(addr) {
  const norm = normalizeArabic(addr);
  if (!norm) return null;
  if (norm.includes('قطاميه')) return 'katameya';
  if (
    norm.includes('تجمع 5') || norm.includes('تجمع الخامس') ||
    norm.includes('نرجس') || norm.includes('ياسمين') || norm.includes('بنفسج') ||
    norm.includes('لوتس') || norm.includes('اندلس') || /حي\s*[1-5]/.test(norm)
  ) return 'tagamoa5';
  if (
    norm.includes('تجمع 3') || norm.includes('تجمع الثالث') ||
    norm.includes('محليه') || norm.includes('شباب') || norm.includes('مستقبل')
  ) return 'tagamoa3';
  return 'other';
}

async function trackUserRegionSelection(addr) {
  try {
    const region = classifyMainRegion(addr);
    if (!region) return;
    const prev = localStorage.getItem('az_logged_region_v5');
    if (prev === region) return;
    localStorage.setItem('az_logged_region_v5', region);
    await setDoc(doc(db, 'analytics', 'summary'), {
      [`region_${region}`]: increment(1)
    }, { merge: true });
  } catch (_) {}
}

let missedSearchTimer = null;
const loggedMissedTerms = new Set();
function scheduleMissedSearchLog(rawTerm) {
  clearTimeout(missedSearchTimer);
  const clean = (rawTerm || '').trim();
  if (clean.length < 3) return;
  const norm = normalizeArabic(clean);
  if (norm.length < 3 || loggedMissedTerms.has(norm)) return;

  missedSearchTimer = setTimeout(async () => {
    try {
      loggedMissedTerms.add(norm);
      const docId = norm.replace(/[^\u0621-\u064Aa-z0-9]+/g, '_').slice(0, 48);
      if (!docId) return;
      await setDoc(doc(db, 'missedSearches', docId), {
        term: clean.slice(0, 60),
        normTerm: norm,
        count: increment(1),
        areaFilter: currentAreaFilter,
        lastSearchedAt: serverTimestamp()
      }, { merge: true });
    } catch (_) {}
  }, 1600);
}

// =========================================================================
// 1.5 بانر الإعلانات المتحرك بالصور (Promo Slider Engine)
// =========================================================================
let promoIndex = 0;
let promoTimer = null;
const BANNERS_CACHE_KEY = 'azwetna_banners_cache_v55';
const BANNERS_TTL_MS = 5 * 60 * 1000;

function getTodayIsoDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function stopPromoAutoPlay() {
  if (promoTimer) {
    clearInterval(promoTimer);
    promoTimer = null;
  }
}

function startPromoAutoPlay() {
  stopPromoAutoPlay();
  if (promoBanners.length <= 1) return;
  promoTimer = setInterval(() => {
    goToPromoSlide((promoIndex + 1) % promoBanners.length);
  }, 4500);
}

function goToPromoSlide(idx) {
  if (!promoBanners.length) return;
  promoIndex = ((idx % promoBanners.length) + promoBanners.length) % promoBanners.length;
  const track = document.getElementById('promoSliderTrack');
  if (track) {
    track.style.transform = `translateX(-${promoIndex * 100}%)`;
  }
  const dotsWrap = document.getElementById('promoSliderDots');
  if (dotsWrap) {
    dotsWrap.querySelectorAll('.promo-dot').forEach((d, i) => {
      d.classList.toggle('active', i === promoIndex);
    });
  }
}

function handleBannerClick(banner) {
  if (!banner) return;
  const type = banner.actionType || 'none';
  const val = (banner.actionValue || '').trim();
  if (type === 'category' && val) {
    window.selectCategory(val);
    document.getElementById('activeCategoryHeader')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (type === 'worker' && val) {
    window.openWorkerDetailsModal(val);
  } else if (type === 'register') {
    window.location.href = 'register.html';
  } else if (type === 'link' && val) {
    const url = /^https?:\/\//i.test(val) ? val : `https://${val}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function renderPromoBanners() {
  const section = document.getElementById('promoBannerSection');
  const viewport = document.getElementById('promoSliderViewport');
  const track = document.getElementById('promoSliderTrack');
  const dotsWrap = document.getElementById('promoSliderDots');
  if (!section || !viewport || !track || !dotsWrap) return;

  if (!promoBanners.length) {
    section.style.display = 'none';
    stopPromoAutoPlay();
    return;
  }

  section.style.display = 'block';
  viewport.classList.toggle('has-multi', promoBanners.length > 1);

   const isEn = window.getAzLang && window.getAzLang() === 'en';
  const dirAttr = isEn ? 'ltr' : 'rtl';

  track.innerHTML = promoBanners.map((b, i) => {
    const clickable = b.actionType && b.actionType !== 'none';
    const rawTitle = (b.title || '').trim();
    const showOverlayText = rawTitle && !rawTitle.startsWith('#');
    const displayTitle = showOverlayText ? (isEn ? commonLabel(rawTitle) : rawTitle) : '';

    let ctaText = '';
    if (clickable) {
      if (b.actionType === 'worker') ctaText = isEn ? 'View Card →' : 'عرض الكارت ←';
      else if (b.actionType === 'category') ctaText = isEn ? 'Browse →' : 'تصفح القسم ←';
      else if (b.actionType === 'register') ctaText = isEn ? 'Register Free →' : 'سجّل مجاناً ←';
      else if (b.actionType === 'link') ctaText = isEn ? 'Open →' : 'تواصل الآن ←';
    }

    return `
      <div class="promo-slide ${clickable ? 'is-clickable' : ''}" data-bidx="${i}" role="${clickable ? 'button' : 'img'}" tabindex="${clickable ? '0' : '-1'}" aria-label="${escapeHtml(rawTitle || 'إعلان عزوتنا')}">
        <img class="promo-banner-img" src="${escapeHtml(b.imageData)}" alt="${escapeHtml(rawTitle || 'إعلان عزوتنا')}" loading="${i === 0 ? 'eager' : 'lazy'}">
        <span class="promo-ad-pill">${escapeHtml(t('banner_ad_badge'))}</span>
        ${(displayTitle || ctaText) ? `
          <div class="promo-overlay" dir="${dirAttr}">
            ${displayTitle ? `<div class="promo-overlay-title">${escapeHtml(displayTitle)}</div>` : '<div></div>'}
            ${ctaText ? `<span class="promo-overlay-cta">${escapeHtml(ctaText)}</span>` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');


  if (promoBanners.length > 1) {
    dotsWrap.style.display = 'flex';
    dotsWrap.innerHTML = promoBanners.map((_, i) => `
      <button type="button" class="promo-dot ${i === 0 ? 'active' : ''}" data-dot="${i}" aria-label="Slide ${i + 1}"></button>
    `).join('');
    dotsWrap.querySelectorAll('.promo-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        goToPromoSlide(Number(dot.getAttribute('data-dot')));
        startPromoAutoPlay();
      });
    });
  } else {
    dotsWrap.style.display = 'none';
    dotsWrap.innerHTML = '';
  }

  track.querySelectorAll('.promo-slide').forEach(slide => {
    slide.addEventListener('click', () => {
      const idx = Number(slide.getAttribute('data-bidx'));
      handleBannerClick(promoBanners[idx]);
    });
    slide.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const idx = Number(slide.getAttribute('data-bidx'));
        handleBannerClick(promoBanners[idx]);
      }
    });
  });

  promoIndex = 0;
  goToPromoSlide(0);
  startPromoAutoPlay();
}

function bindPromoSliderControls() {
  const viewport = document.getElementById('promoSliderViewport');
  const prevBtn = document.getElementById('promoPrevBtn');
  const nextBtn = document.getElementById('promoNextBtn');
  if (!viewport) return;

  prevBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    goToPromoSlide(promoIndex - 1);
    startPromoAutoPlay();
  });
  nextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    goToPromoSlide(promoIndex + 1);
    startPromoAutoPlay();
  });

  viewport.addEventListener('mouseenter', stopPromoAutoPlay);
  viewport.addEventListener('mouseleave', startPromoAutoPlay);

  let touchStartX = 0;
  let touchStartY = 0;
  viewport.addEventListener('touchstart', (e) => {
    stopPromoAutoPlay();
    if (e.touches && e.touches[0]) {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });

  viewport.addEventListener('touchend', (e) => {
    if (e.changedTouches && e.changedTouches[0] && promoBanners.length > 1) {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) goToPromoSlide(promoIndex + 1);
        else goToPromoSlide(promoIndex - 1);
      }
    }
    startPromoAutoPlay();
  }, { passive: true });
}

async function loadPromoBanners() {
  const today = getTodayIsoDate();
  try {
    const cached = JSON.parse(sessionStorage.getItem(BANNERS_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.ts) < BANNERS_TTL_MS && Array.isArray(cached.items) && cached.items.length > 0) {
      
      promoBanners = cached.items.filter(b => b.imageData && (!b.expiresAt || b.expiresAt >= today));
      renderPromoBanners();
      return;
    }
  } catch (_) {}

  try {
    const snap = await getDocs(query(collection(db, "banners"), where("active", "==", true)));
    const list = [];
    snap.forEach(d => {
      const item = { id: d.id, ...d.data() };
      if (item.imageData && (!item.expiresAt || item.expiresAt >= today)) {
        list.push(item);
      }
    });
    list.sort((a, b) => (Number(a.order) || 99) - (Number(b.order) || 99));
    promoBanners = list;
    try {
      sessionStorage.setItem(BANNERS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: list }));
    } catch (_) {}
    renderPromoBanners();
  } catch (_) {}
}

// =========================================================================
// 2. محرك القرب الجغرافي (التجمع الخامس + التجمع الثالث + القطامية)
// =========================================================================
function normalizeArabic(text) {
  if (!text) return "";
  return String(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/(^|\s)ال/g, "$1")
    .replace(/(^|\s)(?:اولي|اول)(?=\s|$)/g, "$11")
    .replace(/(^|\s)(?:تانيه|ثانيه|تاني|ثاني)(?=\s|$)/g, "$12")
    .replace(/(^|\s)(?:تالته|ثالثه|تالت|ثالث)(?=\s|$)/g, "$13")
    .replace(/(^|\s)(?:رابعه|رابع)(?=\s|$)/g, "$14")
    .replace(/(^|\s)(?:خامسه|خامس)(?=\s|$)/g, "$15")
    .replace(/(^|\s)(?:سادسه|سادس)(?=\s|$)/g, "$16")
    .replace(/(^|\s)(?:سابعه|سابع)(?=\s|$)/g, "$17")
    .replace(/\s+/g, " ")
    .trim();
}

function extractLocationProfile(rawText) {
  const norm = normalizeArabic(rawText);
  let mainZone = null;

  const mahaliyaMatch = norm.match(/محليه\s*([1-7])/);
  const hayMatch = norm.match(/حي\s*([1-5])/);

  if (mahaliyaMatch) mainZone = `m${mahaliyaMatch[1]}`;
  else if (norm.includes("نرجس")) mainZone = "narges";
  else if (norm.includes("ياسمين")) mainZone = "yasmin";
  else if (norm.includes("بنفسج")) mainZone = "banafseg";
  else if (norm.includes("لوتس")) mainZone = "lotus";
  else if (norm.includes("اندلس")) mainZone = "andalus";
  else if (hayMatch) mainZone = `h${hayMatch[1]}`;
  else if (norm.includes("شباب")) mainZone = "shabab";
  else if (norm.includes("مستقبل")) mainZone = "mostaqbal";
  else if (norm.includes("قطاميه")) mainZone = "katameya";

  let subZone = null;
  const subMatch = norm.match(/(منطقه|مجاوره)\s*([1-9])/);
  if (subMatch) subZone = `${subMatch[1]}_${subMatch[2]}`;

  return { norm, mainZone, subZone };
}

const ZONE_NEIGHBORS = {
  m1: ["m2", "m3", "katameya"],
  m2: ["m1", "m3", "m4", "katameya"],
  m3: ["m1", "m2", "m4", "m5", "h1", "h2"],
  m4: ["m2", "m3", "m5", "m6", "h1"],
  m5: ["m3", "m4", "m6", "m7"],
  m6: ["m4", "m5", "m7", "shabab"],
  m7: ["m5", "m6", "shabab", "mostaqbal"],
  shabab: ["m6", "m7", "mostaqbal", "andalus"],
  mostaqbal: ["m7", "shabab"],
  katameya: ["m1", "m2"],
  h1: ["h2", "h3", "narges", "m3", "m4"],
  h2: ["h1", "h3", "h4", "narges"],
  h3: ["h1", "h2", "h4", "h5"],
  h4: ["h2", "h3", "h5"],
  h5: ["h3", "h4", "narges"],
  narges: ["h1", "h2", "h5", "andalus", "lotus"],
  yasmin: ["banafseg", "h1"],
  banafseg: ["yasmin", "h1"],
  lotus: ["andalus", "narges"],
  andalus: ["lotus", "narges", "shabab"]
};

function getZoneSteps(fromZone, toZone) {
  if (!fromZone || !toZone) return 99;
  if (fromZone === toZone) return 0;
  const visited = new Set([fromZone]);
  const queue = [[fromZone, 0]];
  while (queue.length > 0) {
    const [curr, dist] = queue.shift();
    for (const next of (ZONE_NEIGHBORS[curr] || [])) {
      if (next === toZone) return dist + 1;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([next, dist + 1]);
      }
    }
  }
  return 50;
}

function evaluateProximity(userAddress, workerArea) {
  if (!userAddress || !workerArea) return { rank: 99, badgeHTML: "" };
  const userLoc = extractLocationProfile(userAddress);
  const workerLoc = extractLocationProfile(workerArea);

  if (userLoc.mainZone && workerLoc.mainZone) {
    const steps = getZoneSteps(userLoc.mainZone, workerLoc.mainZone);
    if (steps === 0) {
      return {
        rank: (userLoc.subZone && workerLoc.subZone && userLoc.subZone === workerLoc.subZone) ? 0 : 1,
        badgeHTML: `<span class="wc-badge badge-exact">${escapeHtml(t('badge_exact'))}</span>`
      };
    }
    if (steps === 1) {
      return { rank: 2, badgeHTML: `<span class="wc-badge badge-near">${escapeHtml(t('badge_near'))}</span>` };
    }
    return { rank: 2 + steps, badgeHTML: "" };
  }

  if (userLoc.norm.length >= 3 && workerLoc.norm.includes(userLoc.norm)) {
    return { rank: 1, badgeHTML: `<span class="wc-badge badge-exact">${escapeHtml(t('badge_exact'))}</span>` };
  }
  return { rank: 99, badgeHTML: "" };
}

function matchesQuickArea(workerArea, areaFilter) {
  if (!areaFilter || areaFilter === 'all') return true;
  const region = classifyMainRegion(workerArea);
  if (region === areaFilter) return true;
  const norm = normalizeArabic(workerArea);
  if (!norm || norm === 'لا يوجد' || norm === 'لايوجد' || (norm.includes('تجمعات') && norm.includes('قطاميه'))) {
    return true;
  }
  return false;
}

function updateAddressPromptUI() {
  const savedAddress = (localStorage.getItem("ezwetna_user_address") || "").trim();
  const dismissed = sessionStorage.getItem("ezwetna_dismissed_addr_prompt") === "1";
  const promptBanner = document.getElementById("addressPromptBanner");
  if (!promptBanner) return;
  promptBanner.classList.toggle("active", !(savedAddress || dismissed));
}

function getProfessionIcon(worker) {
  const catObj = allCategories.find(c => c.id === worker.category);
  const j = `${worker.job || ""} ${worker.category || ""} ${catObj ? catObj.name : ""}`;
  if (j.includes("قرآن") || j.includes("قران") || j.includes("تحفيظ") || j.includes("تجويد")) return "📖";
  if (j.includes("مدرس") || j.includes("تعليم") || j.includes("تأسيس") || j.includes("دروس")) return "🎓";
  if (j.includes("أكل") || j.includes("اكل") || j.includes("مطبخ") || j.includes("حلويات") || j.includes("معجنات")) return "🍲";
  if (j.includes("سمسار") || j.includes("عقار") || j.includes("شقق")) return "🏡";
  if (worker.avatar && worker.avatar !== "🛠️") return worker.avatar;
  if (catObj && catObj.icon && catObj.icon !== "🛠️") return catObj.icon;
  if (j.includes("سباك")) return "🚰";
  if (j.includes("كهربا")) return "⚡";
  if (j.includes("نجار")) return "🪚";
  if (j.includes("تكييف") || j.includes("تبريد")) return "❄️";
  if (j.includes("نقاش") || j.includes("دهان")) return "🎨";
  if (j.includes("مكوج") || j.includes("مغسل") || j.includes("دراي")) return "👔";
  if (j.includes("كوافير") || j.includes("تجميل") || j.includes("حلاق")) return "✂️";
  if (j.includes("ترزي") || j.includes("خياط") || j.includes("تفصيل")) return "🧵";
  if (j.includes("حدايد") || j.includes("بويات")) return "🧰";
  if (j.includes("طبيب") || j.includes("دكتور") || j.includes("عياد") || j.includes("صيدل")) return "🩺";
  if (j.includes("ماركت") || j.includes("بقال") || j.includes("عطار")) return "🛒";
  if (j.includes("مكتب") || j.includes("ادوات")) return "📚";
  if (j.includes("موبايل") || j.includes("دش") || j.includes("كاميرات")) return "📱";
  if (j.includes("غسالات") || j.includes("ثلاجات") || j.includes("بوتاجاز") || j.includes("اجهزه")) return "🔌";
  if (j.includes("توصيل") || j.includes("مشاوير") || j.includes("سياره")) return "🚗";
  if (j.includes("ألوميتال") || j.includes("الوميتال") || j.includes("سلك")) return "🪟";
  return worker.avatar || "🛠️";
}

function formatWaNumber(raw) {
  const clean = (raw || "").replace(/[^0-9]/g, '');
  if (!clean) return '';
  return clean.startsWith('0') ? '2' + clean : (clean.startsWith('20') ? clean : '20' + clean);
}

function getPreferredWaPhone(worker) {
  const p1 = (worker.phone || '').replace(/[^0-9]/g, '');
  const p2 = (worker.phone2 || '').replace(/[^0-9]/g, '');
  const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(p1 && p1.length === 11);
  const p2Wa = worker.phone2Wa !== undefined ? worker.phone2Wa : false;
  if (p1 && p1Wa) return p1;
  if (p2 && p2Wa) return p2;
  return p1 || p2;
}

function getWalletDisplayPhone(worker) {
  const wp = (worker.walletPhone || '').replace(/[^0-9]/g, '');
  if (wp) return wp;
  return (worker.phone || '').replace(/[^0-9]/g, '');
}

function getWeightedScore(worker) {
  const v = Number(worker.ratingsCount) || 0;
  const r = Number(worker.rating) || 0;
  if (v <= 0 || r <= 0) return 4.15;
  const C = 4.2;
  const m = 3;
  return (r * v + C * m) / (v + m);
}

window.trackAction = async function(workerId, actionType, workerName = "") {
  if (!workerId) return;
  try {
    const ratedList = JSON.parse(localStorage.getItem("ezwetna_rated_workers") || "[]");
    if (!ratedList.includes(workerId)) {
      localStorage.setItem("ezwetna_last_contacted", JSON.stringify({
        id: workerId,
        name: workerName || "مقدم الخدمة",
        time: Date.now()
      }));
    }
    const fieldToUpdate = actionType === 'call' ? 'callClicks' : 'waClicks';
    await updateDoc(doc(db, "workers", workerId), { [fieldToUpdate]: increment(1) });
  } catch (_) {}
};

// =========================================================================
// 3. التواصل + نسخ الرقم + شات إيصال التحويل المباشر
// =========================================================================
window.copyWorkerNumber = async function(phoneNumber) {
  const clean = (phoneNumber || '').replace(/[^0-9]/g, '');
  if (!clean) return;
  const ok = await copyToClipboard(clean);
  showToast(ok ? t('toast_copied') : clean, 3200);
};

window.sendPaymentReceiptWa = function(workerId) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;
  const targetWa = getPreferredWaPhone(worker) || getWalletDisplayPhone(worker);
  if (!targetWa) return;
  showToast(t('det_send_receipt_tip'), 3800);
  const msg = encodeURIComponent(
    `السلام عليكم أ/ ${worker.name || ''}،\nده إيصال التحويل بتاع شغل النهارده 🧾✅\n— عن طريق تطبيق «عَزْوَتْنَا» (دليل التجمعات والقطامية)`
  );
  window.open(`https://wa.me/${formatWaNumber(targetWa)}?text=${msg}`, '_blank', 'noopener,noreferrer');
};

window.shareWorkerCard = async function(workerId) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;
  const cardUrl = `https://azwetna.web.app/?w=${encodeURIComponent(worker.id)}`;
  const shareTitle = `${worker.name} — ${worker.job || ''} | عَزْوَتْنَا`;
  const shareText = `🤝 ترشيح من دليل «عَزْوَتْنَا»:\n${worker.name} (${worker.job || ''})\n📍 ${worker.area || 'التجمعات والقطامية'}\nشوف التقييمات وتواصل مباشرة من هنا:`;
  if (navigator.share) {
    try {
      await navigator.share({ title: shareTitle, text: shareText, url: cardUrl });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const ok = await copyToClipboard(`${shareText}\n${cardUrl}`);
  showToast(ok ? t('toast_card_link_copied') : cardUrl, 3200);
};

async function triggerShareApp() {
  const officialUrl = "https://azwetna.web.app/";
  const shareText = t('share_app_text');
  if (navigator.share) {
    try {
      await navigator.share({ title: t('share_app_title'), text: shareText, url: officialUrl });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const ok = await copyToClipboard(`${shareText}\n${officialUrl}`);
  showToast(ok ? t('toast_app_link_copied') : officialUrl, 3000);
}

window.handleContactClick = function(workerId, mode) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;

  const cleanPhone1 = (worker.phone || '').replace(/[^0-9]/g, '');
  const cleanPhone2 = (worker.phone2 || '').replace(/[^0-9]/g, '');

  const p1Call = worker.phone1Call !== undefined ? worker.phone1Call : Boolean(cleanPhone1);
  const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(cleanPhone1 && cleanPhone1.length === 11);
  const p2Call = worker.phone2Call !== undefined ? worker.phone2Call : Boolean(cleanPhone2);
  const p2Wa = worker.phone2Wa !== undefined ? worker.phone2Wa : false;

  const savedAddress = (localStorage.getItem("ezwetna_user_address") || "").trim();
  const addressPart = savedAddress ? `، أنا جارك من (${savedAddress})` : "";
  const waMsg = encodeURIComponent(
    `السلام عليكم، جيت لحضرتك من تطبيق «عَزْوَتْنَا» (دليل التجمعات والقطامية)${addressPart} ومحتاج أستفسر بخصوص: `
  );

  const options = [];
  if (mode === 'call') {
    if (cleanPhone1 && p1Call) options.push({ num: cleanPhone1, label: t('chooser_p1_call') });
    if (cleanPhone2 && p2Call && cleanPhone2 !== cleanPhone1) options.push({ num: cleanPhone2, label: t('chooser_p2_call') });
  } else {
    if (cleanPhone1 && p1Wa) options.push({ num: cleanPhone1, label: t('chooser_p1_wa') });
    if (cleanPhone2 && p2Wa && cleanPhone2 !== cleanPhone1) options.push({ num: cleanPhone2, label: t('chooser_p2_wa') });
  }

  if (options.length === 0) return;

  if (options.length === 1) {
    trackAction(worker.id, mode, worker.name);
    if (mode === 'call') {
      showToast(t('toast_call_tip'), 3500);
      window.location.href = `tel:${options[0].num}`;
    } else {
      window.open(`https://wa.me/${formatWaNumber(options[0].num)}?text=${waMsg}`, '_blank', 'noopener,noreferrer');
    }
    return;
  }

  const modal = document.getElementById("contactChooserModal");
  const title = document.getElementById("chooserModalTitle");
  const sub = document.getElementById("chooserModalSub");
  const container = document.getElementById("chooserButtonsContainer");
  if (!modal || !container) return;

  title.textContent = mode === 'call' ? t('chooser_title_call') : t('chooser_title_wa');
  sub.textContent = nameLabel(worker.name || '');
  container.innerHTML = "";

  options.forEach((opt, idx) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex; gap:6px; align-items:center;';

    const a = document.createElement('a');
    a.href = mode === 'call' ? `tel:${opt.num}` : `https://wa.me/${formatWaNumber(opt.num)}?text=${waMsg}`;
    if (mode === 'wa') {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    const bg = mode === 'call' ? (idx === 0 ? '#0f4c5c' : '#334155') : '#25D366';
    const icon = mode === 'call' ? '<i class="fa-solid fa-phone"></i>' : '<i class="fa-brands fa-whatsapp"></i>';
    a.style.cssText = `flex:1; display:flex; align-items:center; justify-content:space-between; padding:11px 14px; background:${bg}; color:#fff; border-radius:12px; text-decoration:none; font-weight:700; font-size:0.86rem;`;
    a.innerHTML = `<span>${icon} ${escapeHtml(opt.label)}</span><span dir="ltr" style="background:rgba(255,255,255,0.2); padding:2px 8px; border-radius:8px; font-size:0.8rem;">${escapeHtml(opt.num)}</span>`;
    a.addEventListener('click', () => {
      trackAction(worker.id, mode, worker.name);
      if (mode === 'call') showToast(t('toast_call_tip'), 3200);
      window.closeAzModal('contactChooserModal', false);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.title = t('det_copy_num');
    copyBtn.style.cssText = 'width:42px; height:42px; border-radius:12px; border:1px solid #cbd5e1; background:#f8fafc; color:#0f4c5c; cursor:pointer; font-size:0.95rem; flex-shrink:0;';
    copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i>';
    copyBtn.addEventListener('click', () => window.copyWorkerNumber(opt.num));

    row.appendChild(a);
    row.appendChild(copyBtn);
    container.appendChild(row);
  });

  window.openAzModal("contactChooserModal");
};

// =========================================================================
// 4. درج التفاصيل الكامل (Bottom Sheet)
// =========================================================================
function buildSocialMeta(url) {
  const fullUrl = url.startsWith('http') ? url : `https://${url}`;
  const low = fullUrl.toLowerCase();
  if (low.includes('facebook.com') || low.includes('fb.com') || low.includes('fb.watch')) return { url: fullUrl, bg: '#1877F2', icon: 'fa-brands fa-facebook-f' };
  if (low.includes('instagram.com')) return { url: fullUrl, bg: '#E1306C', icon: 'fa-brands fa-instagram' };
  if (low.includes('tiktok.com')) return { url: fullUrl, bg: '#111827', icon: 'fa-brands fa-tiktok' };
  if (low.includes('youtube.com') || low.includes('youtu.be')) return { url: fullUrl, bg: '#FF0000', icon: 'fa-brands fa-youtube' };
  if (low.includes('linkedin.com')) return { url: fullUrl, bg: '#0A66C2', icon: 'fa-brands fa-linkedin-in' };
  return { url: fullUrl, bg: '#0f4c5c', icon: 'fa-solid fa-globe' };
}

window.openWorkerDetailsModal = function(workerId, reRenderOnly = false) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;
  openDetailWorkerId = workerId;

  const modal = document.getElementById('workerDetailsModal');
  const content = document.getElementById('workerDetailsContent');
  if (!modal || !content) return;

  const iconEmoji = getProfessionIcon(worker);
  const ratingCount = Number(worker.ratingsCount) || 0;
  const ratingVal = Number(worker.rating || 0).toFixed(1);
  const ratingPillHtml = ratingCount > 0
    ? `<span class="wc-star-pill"><i class="fa-solid fa-star" style="color:#f59e0b; font-size:0.65rem;"></i> ${ratingVal} (${ratingCount})</span>`
    : `<span class="wc-new-pill">${escapeHtml(t('badge_new'))}</span>`;

  const rawArea = (worker.area || '').trim();
  const displayArea = (!rawArea || rawArea === 'لا يوجد' || rawArea === 'لايوجد') ? t('default_area') : areaLabel(rawArea);

  const urlRegex = /((?:https?:\/\/|www\.|(?:m\.|web\.)?(?:facebook|instagram|tiktok|youtube|linkedin)\.com\/|fb\.com\/|youtu\.be\/)[^\s)]+)/i;
  let rawBio = (worker.bio || '').trim();
  let socialUrl = (worker.socialLink || worker.link || '').trim();
  if (!socialUrl && rawBio) {
    const m = rawBio.match(urlRegex);
    if (m) socialUrl = m[1];
  }
  const cleanBio = rawBio.replace(urlRegex, '').replace(/\(\s*\)/g, '').replace(/[\s()]+$/g, '').trim();
  const displayBio = cleanBio ? commonLabel(cleanBio) : t('default_bio');
  const displayExp = worker.experience ? commonLabel(worker.experience) : '';
  const hasCard = Boolean(worker.hasCard || worker.cardImage || worker.photoUrl);

  const cleanPhone1 = (worker.phone || '').replace(/[^0-9]/g, '');
  const cleanPhone2 = (worker.phone2 || '').replace(/[^0-9]/g, '');
  const p1Call = worker.phone1Call !== undefined ? worker.phone1Call : Boolean(cleanPhone1);
  const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(cleanPhone1 && cleanPhone1.length === 11);
  const p2Call = worker.phone2Call !== undefined ? worker.phone2Call : Boolean(cleanPhone2);
  const p2Wa = worker.phone2Wa !== undefined ? worker.phone2Wa : false;
  const hasAnyCall = (cleanPhone1 && p1Call) || (cleanPhone2 && p2Call);
  const hasAnyWa = (cleanPhone1 && p1Wa) || (cleanPhone2 && p2Wa);

  const transferNum = getWalletDisplayPhone(worker);
  const hasConfirmedWallet = Boolean(worker.acceptsWallet);
  const socialMeta = socialUrl ? buildSocialMeta(socialUrl) : null;

  const paymentSectionHtml = !transferNum ? '' : (
    hasConfirmedWallet ? `
      <div class="wallet-transfer-box">
        <div class="wallet-transfer-title">${escapeHtml(t('det_transfer_title'))}</div>
        <div class="wallet-transfer-sub">${escapeHtml(t('det_transfer_sub'))}</div>
        <div class="wallet-num-pill">
          <span style="font-size:0.74rem; color:#6B21A8;">${escapeHtml(t('det_wallet_num'))}</span>
          <span dir="ltr">${escapeHtml(transferNum)}</span>
        </div>
        <div class="wallet-actions-row">
          <button type="button" id="detCopyNumBtn" class="wallet-btn wallet-btn-copy">${escapeHtml(t('det_copy_num'))}</button>
          <button type="button" id="detReceiptBtn" class="wallet-btn wallet-btn-receipt">${escapeHtml(t('det_send_receipt'))}</button>
        </div>
      </div>
    ` : `
      <div class="quick-phone-box">
        <div class="quick-phone-title">${escapeHtml(t('det_quick_phone_title'))}</div>
        <div class="quick-phone-pill">
          <span style="font-size:0.74rem; color:#475569;">${escapeHtml(t('det_quick_phone_lbl'))}</span>
          <span dir="ltr">${escapeHtml(transferNum)}</span>
        </div>
        <div class="wallet-actions-row">
          <button type="button" id="detCopyNumBtn" class="wallet-btn" style="background:#fff; color:var(--primary); border:1px solid #cbd5e1; ${hasAnyWa ? '' : 'grid-column:1/-1;'}">${escapeHtml(t('det_copy_num'))}</button>
          ${hasAnyWa ? `<button type="button" id="detReceiptBtn" class="wallet-btn wallet-btn-receipt">${escapeHtml(t('det_send_receipt'))}</button>` : ''}
        </div>
        <div class="quick-phone-note">ℹ️ ${escapeHtml(t('det_quick_phone_note'))}</div>
      </div>
    `
  );

  content.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:12px;">
      <div style="display:flex; align-items:center; gap:10px; min-width:0;">
        <div class="worker-avatar" style="width:50px; height:50px; font-size:1.5rem;">${escapeHtml(iconEmoji)}</div>
        <div style="min-width:0;">
          <h3 dir="auto" style="margin:0; font-size:1.05rem; font-weight:800; color:#0f172a; line-height:1.3;">${escapeHtml(nameLabel(worker.name))}</h3>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:4px;">
            <span style="background:var(--primary-soft); color:var(--primary); padding:2px 9px; border-radius:999px; font-size:0.74rem; font-weight:800;">${escapeHtml(catLabel(worker.job || ''))}</span>
            ${ratingPillHtml}
            ${worker.isEmergency ? `<span class="wc-badge badge-emg">${escapeHtml(t('badge_emergency'))}</span>` : ''}
            ${hasConfirmedWallet ? `<span class="wc-badge badge-wallet">${escapeHtml(t('badge_wallet'))}</span>` : ''}
          </div>
        </div>
      </div>
      <button type="button" id="closeDetailsSheetBtn" class="modal-close-btn" aria-label="إغلاق">✕</button>
    </div>

    <div style="background:#f8fafc; border:1px solid #e5ebf0; border-radius:14px; padding:11px 13px; font-size:0.8rem; color:#334155; display:flex; flex-direction:column; gap:6px; margin-bottom:10px;">
      <div dir="auto"><i class="fa-solid fa-location-dot" style="color:#e63946; margin-inline-end:5px;"></i> <strong>${escapeHtml(displayArea)}</strong></div>
      ${displayExp ? `<div dir="auto"><i class="fa-solid fa-briefcase" style="color:var(--primary); margin-inline-end:5px;"></i> <strong>${escapeHtml(t('exp_prefix'))}</strong> <span dir="auto">${escapeHtml(displayExp)}</span></div>` : ''}
      <div dir="auto" style="color:#475569; line-height:1.6;">${escapeHtml(displayBio)}</div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
      <button type="button" id="detCallBtn" class="wc-btn wc-btn-call" style="height:40px;" ${hasAnyCall ? '' : 'disabled'}>
        <i class="fa-solid fa-phone"></i> <span>${escapeHtml(t('btn_call'))}</span>
      </button>
      <button type="button" id="detWaBtn" class="wc-btn wc-btn-wa" style="height:40px;" ${hasAnyWa ? '' : 'disabled'}>
        <i class="fa-brands fa-whatsapp"></i> <span>${escapeHtml(t('btn_wa'))}</span>
      </button>
    </div>

    ${paymentSectionHtml}

    <div class="details-secondary-grid">
      <button type="button" id="detRateBtn" class="det-sec-btn" style="background:#FFFBEB; border-color:#FDE68A; color:#B45309;">${escapeHtml(t('det_rate'))}</button>
      <button type="button" id="detReviewsBtn" class="det-sec-btn">${escapeHtml(t('det_reviews'))} (${ratingCount})</button>
      ${hasCard ? `<button type="button" id="detCardBtn" class="det-sec-btn" style="background:#F0F9FF; border-color:#BAE6FD; color:#0369A1;">${escapeHtml(t('det_view_card'))}</button>` : ''}
      ${socialMeta ? `<a href="${escapeHtml(socialMeta.url)}" target="_blank" rel="noopener noreferrer" class="det-sec-btn" style="background:${socialMeta.bg}; border-color:${socialMeta.bg}; color:#fff;"><i class="${socialMeta.icon}"></i> <span>${escapeHtml(t('det_visit_link'))}</span></a>` : ''}
      <button type="button" id="detShareBtn" class="det-sec-btn" style="${(!hasCard && !socialMeta) ? 'grid-column: 1 / -1;' : ''}">${escapeHtml(t('det_share'))}</button>
    </div>

    <button type="button" id="detReportBtn" class="det-report-btn">${escapeHtml(t('det_report'))}</button>
  `;

  document.getElementById('closeDetailsSheetBtn')?.addEventListener('click', closeWorkerDetailsModal);
  document.getElementById('detCallBtn')?.addEventListener('click', () => window.handleContactClick(worker.id, 'call'));
  document.getElementById('detWaBtn')?.addEventListener('click', () => window.handleContactClick(worker.id, 'wa'));
  document.getElementById('detCopyNumBtn')?.addEventListener('click', () => window.copyWorkerNumber(transferNum));
  document.getElementById('detReceiptBtn')?.addEventListener('click', () => window.sendPaymentReceiptWa(worker.id));

  document.getElementById('detRateBtn')?.addEventListener('click', () => {
    window.openRatingModal(worker.id, worker.name, 'workerDetailsModal');
  });
  document.getElementById('detReviewsBtn')?.addEventListener('click', () => {
    window.viewWorkerReviews(worker.id, worker.name, 'workerDetailsModal');
  });
  document.getElementById('detCardBtn')?.addEventListener('click', () => window.openWorkerCardModal(worker.id));
  document.getElementById('detShareBtn')?.addEventListener('click', () => window.shareWorkerCard(worker.id));
  document.getElementById('detReportBtn')?.addEventListener('click', () => {
    openReportModal(worker.id, worker.name, 'workerDetailsModal');
  });

  if (!reRenderOnly) {
    window.openAzModal('workerDetailsModal');
  }
};

function closeWorkerDetailsModal() {
  window.closeAzModal('workerDetailsModal', false);
}

document.getElementById('workerDetailsModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'workerDetailsModal') closeWorkerDetailsModal();
});

// =========================================================================
// 5. الإبلاغ السريع عن مشكلة / رقم لا يرد
// =========================================================================
function openReportModal(workerId, workerName, fromModalId = null) {
  const modal = document.getElementById('reportModal');
  if (!modal) return;
  document.getElementById('reportWorkerId').value = workerId;
  document.getElementById('reportWorkerName').value = workerName || '';
  document.getElementById('reportWorkerLabel').textContent = `${nameLabel(workerName || '')} — ${t('report_sub')}`;
  document.getElementById('reportNote').value = '';
  if (fromModalId) window.switchAzModal(fromModalId, 'reportModal');
  else window.openAzModal('reportModal');
}

document.getElementById('reportWorkerForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const workerId = document.getElementById('reportWorkerId').value;
  const workerName = document.getElementById('reportWorkerName').value;
  const reason = document.getElementById('reportReason').value;
  const note = document.getElementById('reportNote').value.trim();
  const btn = document.getElementById('submitReportBtn');
  btn.disabled = true;

  try {
    const fullMsg = `🚩 بلاغ عن (${workerName}): ${reason}${note ? ' — ' + note : ''}`;
    await addDoc(collection(db, "suggestions"), {
      type: "report",
      workerId,
      workerName,
      reason,
      message: fullMsg,
      rating: null,
      userName: currentUser ? (currentUser.displayName || 'مستخدم مسجل') : 'جار زائر',
      userPhone: localStorage.getItem("ezwetna_user_phone") || "بدون رقم",
      status: "pending",
      createdAt: serverTimestamp()
    });
    await sendTelegramAlert(`${fullMsg}\n👤 المبلّغ: ${currentUser ? currentUser.displayName : 'زائر'}`);
    window.closeAzModal('reportModal', false);
    showToast(t('toast_report_sent'), 3200);
  } catch (_) {
    alert(t('err_generic'));
  } finally {
    btn.disabled = false;
  }
});

// =========================================================================
// 6. التقييم الذكي + عرض الكارت بتحميل كسول (Lazy-load) + المفضلة
// =========================================================================
function checkSmartReviewBanner() {
  const banner = document.getElementById("smartReviewBanner");
  const nameEl = document.getElementById("smartReviewWorkerName");
  const rateBtn = document.getElementById("smartReviewBtn");
  const dismissBtn = document.getElementById("dismissSmartReviewBtn");
  if (!banner || !nameEl || !rateBtn) return;

  try {
    const lastContact = JSON.parse(localStorage.getItem("ezwetna_last_contacted") || "null");
    const ratedList = JSON.parse(localStorage.getItem("ezwetna_rated_workers") || "[]");
    if (!lastContact || !lastContact.id || ratedList.includes(lastContact.id)) {
      banner.classList.remove("active");
      return;
    }
    nameEl.textContent = nameLabel(lastContact.name);
    banner.classList.add("active");
    rateBtn.onclick = () => window.openRatingModal(lastContact.id, lastContact.name);
    if (dismissBtn) {
      dismissBtn.onclick = () => {
        localStorage.removeItem("ezwetna_last_contacted");
        banner.classList.remove("active");
      };
    }
  } catch (_) {}
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    checkSmartReviewBanner();
    startPromoAutoPlay();
  } else {
    stopPromoAutoPlay();
  }
});

window.openWorkerCardModal = async function(workerId) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;

  const modal = document.getElementById("cardViewerModal");
  const title = document.getElementById("cardModalTitle");
  const img = document.getElementById("cardModalImg");
  const loadingEl = document.getElementById("cardModalLoading");
  const downloadBtn = document.getElementById("downloadCardBtn");
  if (!modal || !img) return;

  if (title) title.textContent = `🪪 ${nameLabel(worker.name)}`;
  window.openAzModal("cardViewerModal");

  let cardData = worker.cardImage || worker.photoUrl || cardImageCache.get(workerId) || "";

  if (!cardData && worker.hasCard) {
    img.style.display = "none";
    if (downloadBtn) downloadBtn.style.display = "none";
    if (loadingEl) {
      loadingEl.textContent = t('loading_card');
      loadingEl.style.display = "block";
    }
    try {
      const cardSnap = await getDoc(doc(db, "workerCards", workerId));
      if (cardSnap.exists() && cardSnap.data().cardImage) {
        cardData = cardSnap.data().cardImage;
        cardImageCache.set(workerId, cardData);
      }
    } catch (_) {}
  }

  if (!cardData) {
    img.style.display = "none";
    if (downloadBtn) downloadBtn.style.display = "none";
    if (loadingEl) {
      loadingEl.textContent = t('no_card_found');
      loadingEl.style.display = "block";
    }
    return;
  }

  if (loadingEl) loadingEl.style.display = "none";
  img.style.display = "block";
  img.src = cardData;
  if (downloadBtn) {
    downloadBtn.style.display = "inline-flex";
    downloadBtn.href = cardData;
    downloadBtn.download = `azwetna-${(worker.name || 'card').replace(/\s+/g, '-')}.jpg`;
  }
};

function getFavorites() {
  try { return JSON.parse(localStorage.getItem("ezwetna_favorites") || "[]"); }
  catch (_) { return []; }
}

window.toggleFavorite = function(workerId) {
  let favs = getFavorites();
  favs = favs.includes(workerId) ? favs.filter(id => id !== workerId) : [...favs, workerId];
  localStorage.setItem("ezwetna_favorites", JSON.stringify(favs));
  renderCategoriesUI();
  filterWorkers(false);
};

function autoFillSavedPhone() {
  const savedPhone = localStorage.getItem("ezwetna_user_phone") || "";
  if (!savedPhone) return;
  const rPhone = document.getElementById("rPhone");
  const sugPhone = document.getElementById("popupSugPhone");
  if (rPhone && !rPhone.value) rPhone.value = savedPhone;
  if (sugPhone && !sugPhone.value) sugPhone.value = savedPhone;
}

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  const navAvatar = document.getElementById('navUserAvatar');
  const navAvatarContainer = document.getElementById('navAvatarContainer');
  const logoutSection = document.getElementById('logoutSection');
  const profileGoogleLoginBtn = document.getElementById('profileGoogleLoginBtn');
  const profileLoggedInText = document.getElementById('profileLoggedInText');

  if (user) {
    if (navAvatar && navAvatarContainer && user.photoURL) {
      navAvatar.src = user.photoURL;
      navAvatarContainer.style.border = "2px solid #10b981";
    }
    if (logoutSection) logoutSection.style.display = "block";
    if (profileGoogleLoginBtn) profileGoogleLoginBtn.style.display = "none";
    if (profileLoggedInText) {
      profileLoggedInText.style.display = "block";
      profileLoggedInText.textContent = `✅ ${user.displayName || user.email}`;
    }

    if (pendingAction && pendingAction.type === 'suggestion') {
      autoFillSavedPhone();
      window.switchAzModal("loginModal", "sugModal");
    } else if (pendingAction && pendingAction.type === 'rate') {
      const act = pendingAction;
      pendingAction = null;
      window.openRatingModal(act.workerId, act.workerName, "loginModal");
      return;
    } else if (openModalStack.includes("loginModal")) {
      window.closeAzModal("loginModal", false);
    }
    pendingAction = null;
  } else {
    if (navAvatar && navAvatarContainer) {
      navAvatar.src = DEFAULT_AVATAR_SVG;
      navAvatarContainer.style.border = "2px solid transparent";
    }
    if (logoutSection) logoutSection.style.display = "none";
    if (profileGoogleLoginBtn) profileGoogleLoginBtn.style.display = "flex";
    if (profileLoggedInText) profileLoggedInText.style.display = "none";
  }
});

async function handleGoogleSignIn() {
  try {
    await signInWithPopup(auth, provider);
  } catch (_) {
    alert(t('err_login'));
  }
}

document.getElementById("googleLoginBtn")?.addEventListener("click", handleGoogleSignIn);
document.getElementById("profileGoogleLoginBtn")?.addEventListener("click", handleGoogleSignIn);

// =========================================================================
// 7. شريط الفلترة الهادئ المختصر + البحث القابل للتمدد
// =========================================================================
const workersList = document.getElementById("workersList");
const searchRowModern = document.getElementById("searchRowModern");
const searchBoxModern = document.getElementById("searchBoxModern");
const searchInput = document.getElementById("searchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const areaQuickFilter = document.getElementById("areaQuickFilter");
const categoriesBar = document.getElementById("categoriesBar");

function syncSearchPlaceholder() {
  if (!searchInput || !searchRowModern) return;
  const expanded = searchRowModern.classList.contains("is-expanded");
  searchInput.setAttribute("placeholder", expanded ? t('search_placeholder') : t('search_short_ph'));
}

function expandSearchBar() {
  if (!searchRowModern) return;
  searchRowModern.classList.add("is-expanded");
  syncSearchPlaceholder();
}

function collapseSearchBarIfEmpty() {
  if (!searchRowModern || !searchInput) return;
  if (!searchInput.value.trim()) {
    searchRowModern.classList.remove("is-expanded");
    syncSearchPlaceholder();
  }
}

searchBoxModern?.addEventListener("click", () => {
  expandSearchBar();
  searchInput?.focus();
});

searchInput?.addEventListener("focus", expandSearchBar);
searchInput?.addEventListener("blur", () => {
  setTimeout(collapseSearchBarIfEmpty, 160);
});

clearSearchBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  if (searchInput) {
    searchInput.value = "";
    searchInput.blur();
  }
  searchRowModern?.classList.remove("is-expanded");
  syncSearchPlaceholder();
  filterWorkers(true);
});

window.selectCategory = function(catId) {
  currentCategory = catId;
  visibleCount = PAGE_SIZE;
  if (openModalStack.includes("allCategoriesModal")) {
    window.closeAzModal("allCategoriesModal", false);
  }
  renderCategoriesUI();
  filterWorkers(true);
};

function renderCategoriesUI() {
  if (!categoriesBar) return;

  const counts = {};
  allWorkers.forEach(w => {
    const c = w.category || "other";
    counts[c] = (counts[c] || 0) + 1;
  });

  const favsCount = allWorkers.filter(w => getFavorites().includes(w.id)).length;
  const navFavsBtnEl = document.getElementById("navFavsBtn");
  const navFavsBadgeEl = document.getElementById("navFavsCountBadge");
  if (navFavsBtnEl) navFavsBtnEl.classList.toggle("fav-nav-active", currentCategory === "favs");
  if (navFavsBadgeEl) {
    navFavsBadgeEl.textContent = String(favsCount);
    navFavsBadgeEl.style.display = favsCount > 0 ? "inline-flex" : "none";
  }

  const emgCount = allWorkers.filter(w => Boolean(w.isEmergency)).length;
  const walletCount = allWorkers.filter(w => Boolean(w.acceptsWallet)).length;
  const sortedCats = [...allCategories].sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));

  let activeSelectionChip = "";
  if (currentCategory !== "all" && currentCategory !== "emergency") {
    let chipLabel = "";
    let chipCount = 0;
    if (currentCategory === "favs") {
      chipLabel = t('cat_favs');
      chipCount = favsCount;
    } else if (currentCategory === "wallet") {
      chipLabel = t('cat_wallet');
      chipCount = walletCount;
    } else {
      const selectedCatObj = allCategories.find(c => c.id === currentCategory);
      if (selectedCatObj) {
        chipLabel = `${selectedCatObj.icon || '🛠️'} ${catLabel(selectedCatObj.name)}`;
        chipCount = counts[selectedCatObj.id] || 0;
      }
    }
    if (chipLabel) {
      activeSelectionChip = `
        <button type="button" class="cat-pill active" data-cat-pick="all" title="${escapeHtml(t('clear_filter_title'))}">
          <span>${escapeHtml(chipLabel)}</span>
          <span class="cat-count-badge">${chipCount}</span>
          <span class="cat-pill-clear">✕</span>
        </button>
      `;
    }
  }

  categoriesBar.innerHTML = `
    <button type="button" class="cat-pill ${currentCategory === 'all' ? 'active' : ''}" data-cat-pick="all">
      ${escapeHtml(t('cat_all'))} <span class="cat-count-badge">${allWorkers.length}</span>
    </button>
    ${emgCount > 0 ? `
      <button type="button" class="cat-pill ${currentCategory === 'emergency' ? 'active' : ''}" data-cat-pick="emergency">
        ${escapeHtml(t('cat_emergency'))} <span class="cat-count-badge">${emgCount}</span>
      </button>
    ` : ''}
    ${activeSelectionChip}
  `;

  categoriesBar.querySelectorAll('[data-cat-pick]').forEach(btn => {
    btn.addEventListener('click', () => window.selectCategory(btn.getAttribute('data-cat-pick')));
  });

  const navCatsBtn = document.getElementById("navCatsBtn");
  if (navCatsBtn) {
    navCatsBtn.onclick = () => {
      window.openAzModal("allCategoriesModal");
    };
  }

  const gridContainer = document.getElementById("allCategoriesGrid");
  const modalTitle = document.getElementById("allCatsModalTitle");
  if (modalTitle) modalTitle.textContent = `${t('modal_cats_title')} (${allCategories.length})`;
  if (gridContainer) {
    gridContainer.innerHTML = `
      <div class="cat-grid-card ${currentCategory === 'all' ? 'active' : ''}" data-grid-cat="all">
        <span class="cat-grid-icon">📋</span>
        <span class="cat-grid-name">${escapeHtml(t('modal_cats_all'))}</span>
        <span class="cat-grid-count">${allWorkers.length}</span>
      </div>
      <div class="cat-grid-card ${currentCategory === 'emergency' ? 'active' : ''}" data-grid-cat="emergency">
        <span class="cat-grid-icon">🚨</span>
        <span class="cat-grid-name">${escapeHtml(t('modal_cats_emg'))}</span>
        <span class="cat-grid-count">${emgCount}</span>
      </div>
      ${walletCount > 0 ? `
        <div class="cat-grid-card ${currentCategory === 'wallet' ? 'active' : ''}" data-grid-cat="wallet">
          <span class="cat-grid-icon">💳</span>
          <span class="cat-grid-name">${escapeHtml(t('modal_cats_wallet'))}</span>
          <span class="cat-grid-count">${walletCount}</span>
        </div>
      ` : ''}
      ${sortedCats.map(cat => `
        <div class="cat-grid-card ${currentCategory === cat.id ? 'active' : ''}" data-grid-cat="${escapeHtml(cat.id)}">
          <span class="cat-grid-icon">${escapeHtml(cat.icon || '🛠️')}</span>
          <span class="cat-grid-name">${escapeHtml(catLabel(cat.name))}</span>
          <span class="cat-grid-count">${counts[cat.id] || 0}</span>
        </div>
      `).join("")}
    `;
    gridContainer.querySelectorAll('[data-grid-cat]').forEach(card => {
      card.addEventListener('click', () => window.selectCategory(card.getAttribute('data-grid-cat')));
    });
  }
}

const CACHE_KEY = 'azwetna_dir_cache_v55';
const CACHE_TTL_MS = 5 * 60 * 1000;

async function initDirectoryData() {
  let hydratedFromCache = false;
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS && Array.isArray(cached.workers) && cached.workers.length) {
      allCategories = cached.categories || [];
      allWorkers = cached.workers || [];
      hydratedFromCache = true;
      renderCategoriesUI();
      filterWorkers(true);
      checkSmartReviewBanner();
      checkDeepLinkWorker();
    }
  } catch (_) {}

  if (hydratedFromCache) return;

  try {
    const [catSnap, workerSnap] = await Promise.all([
      getDocs(collection(db, "categories")),
      getDocs(query(collection(db, "workers"), where("status", "==", "approved")))
    ]);

    allCategories = [];
    catSnap.forEach(d => allCategories.push({ docId: d.id, ...d.data() }));

    allWorkers = [];
    workerSnap.forEach(d => {
      const data = d.data();
      const hasLegacyCard = Boolean(data.cardImage || data.photoUrl);
      if (data.cardImage) cardImageCache.set(d.id, data.cardImage);
      allWorkers.push({
        id: d.id,
        ...data,
        hasCard: Boolean(data.hasCard || hasLegacyCard)
      });
    });

    try {
      const lightWorkers = allWorkers.map(({ cardImage, ...rest }) => rest);
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({
        ts: Date.now(),
        categories: allCategories,
        workers: lightWorkers
      }));
    } catch (_) {}

    renderCategoriesUI();
    filterWorkers(true);
    checkSmartReviewBanner();
    checkDeepLinkWorker();
  } catch (error) {
    console.error(error);
  }
}

let deepLinkHandled = false;
function checkDeepLinkWorker() {
  if (deepLinkHandled) return;
  const params = new URLSearchParams(window.location.search);
  const wId = params.get('w');
  if (wId && allWorkers.some(w => w.id === wId)) {
    deepLinkHandled = true;
    setTimeout(() => window.openWorkerDetailsModal(wId), 250);
  }
}

function updateActiveCategoryHeader(filteredCount) {
  const titleEl = document.getElementById("activeCatTitleText");
  const countEl = document.getElementById("activeCatCountText");
  if (!titleEl || !countEl) return;

  const rawSearch = searchInput ? searchInput.value.trim() : "";
  if (rawSearch) {
    titleEl.textContent = `${t('hdr_search')} "${rawSearch}"`;
    countEl.textContent = `(${filteredCount} ${t('results_suffix')})`;
    return;
  }

  if (currentCategory === "all") titleEl.textContent = t('hdr_all');
  else if (currentCategory === "favs") titleEl.textContent = t('hdr_favs');
  else if (currentCategory === "emergency") titleEl.textContent = t('hdr_emergency');
  else if (currentCategory === "wallet") titleEl.textContent = t('hdr_wallet');
  else {
    const catObj = allCategories.find(c => c.id === currentCategory);
    titleEl.textContent = catObj ? `${catObj.icon || '🛠️'} ${t('hdr_cat_pre')} ${catLabel(catObj.name)}` : t('hdr_all');
  }
  countEl.textContent = `(${filteredCount} ${t('avail_suffix')})`;
}

function renderWorkers(workers) {
  if (!workersList) return;
  const loadMoreContainer = document.getElementById("loadMoreContainer");
  const loadMoreBtn = document.getElementById("loadMoreBtn");

  updateActiveCategoryHeader(workers.length);

  if (workers.length === 0) {
    if (loadMoreContainer) loadMoreContainer.style.display = "none";
    const rawSearch = searchInput ? searchInput.value.trim() : "";
    if (rawSearch.length >= 3) scheduleMissedSearchLog(rawSearch);

    const emptyMsg = currentCategory === "favs" ? t('empty_favs') : t('empty_search');
    workersList.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:42px 16px; color:#64748B; background:#fff; border:1px solid #e5ebf0; border-radius:18px;"><p style="font-size:0.92rem; font-weight:700;">${escapeHtml(emptyMsg)}</p></div>`;
    return;
  }

  const favs = getFavorites();
  const savedAddress = (localStorage.getItem("ezwetna_user_address") || "").trim();

  const enriched = workers.map(w => {
    const prox = evaluateProximity(savedAddress, w.area);
    return { ...w, _proxRank: prox.rank, _proxBadge: prox.badgeHTML, _wScore: getWeightedScore(w) };
  });

  enriched.sort((a, b) => {
    if (savedAddress && a._proxRank !== b._proxRank) return a._proxRank - b._proxRank;
    const scoreDiff = b._wScore - a._wScore;
    if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
    const cDiff = (Number(b.ratingsCount) || 0) - (Number(a.ratingsCount) || 0);
    if (cDiff !== 0) return cDiff;
    return ((Number(b.callClicks) || 0) + (Number(b.waClicks) || 0)) - ((Number(a.callClicks) || 0) + (Number(a.waClicks) || 0));
  });

  const visibleSlice = enriched.slice(0, visibleCount);
  const remaining = enriched.length - visibleSlice.length;

  if (loadMoreContainer && loadMoreBtn) {
    if (remaining > 0) {
      loadMoreContainer.style.display = "block";
      loadMoreBtn.textContent = `${t('load_more_pre')} ${remaining}${t('load_more_post')}`;
      loadMoreBtn.onclick = () => {
        visibleCount += PAGE_SIZE;
        renderWorkers(workers);
      };
    } else {
      loadMoreContainer.style.display = "none";
    }
  }

  const urlRegex = /((?:https?:\/\/|www\.|(?:m\.|web\.)?(?:facebook|instagram|tiktok|youtube|linkedin)\.com\/|fb\.com\/|youtu\.be\/)[^\s)]+)/i;

  workersList.innerHTML = visibleSlice.map(worker => {
    const cleanPhone1 = (worker.phone || '').replace(/[^0-9]/g, '');
    const cleanPhone2 = (worker.phone2 || '').replace(/[^0-9]/g, '');
    const p1Call = worker.phone1Call !== undefined ? worker.phone1Call : Boolean(cleanPhone1);
    const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(cleanPhone1 && cleanPhone1.length === 11);
    const p2Call = worker.phone2Call !== undefined ? worker.phone2Call : Boolean(cleanPhone2);
    const p2Wa = worker.phone2Wa !== undefined ? worker.phone2Wa : false;

    const hasAnyCall = (cleanPhone1 && p1Call) || (cleanPhone2 && p2Call);
    const hasAnyWa = (cleanPhone1 && p1Wa) || (cleanPhone2 && p2Wa);

    const iconEmoji = getProfessionIcon(worker);
    const ratingCount = Number(worker.ratingsCount) || 0;
    const ratingVal = Number(worker.rating || 0).toFixed(1);
    const ratingBadgeHtml = ratingCount > 0
      ? `<span class="wc-star-pill" data-act="rate"><i class="fa-solid fa-star" style="color:#f59e0b; font-size:0.64rem;"></i> ${ratingVal}</span>`
      : `<span class="wc-new-pill" data-act="rate">${escapeHtml(t('badge_new'))}</span>`;

    const isFav = favs.includes(worker.id);
    const rawArea = (worker.area || '').trim();
    const displayArea = (!rawArea || rawArea === 'لا يوجد' || rawArea === 'لايوجد') ? t('default_area') : areaLabel(rawArea);
    const cleanBio = (worker.bio || '').replace(urlRegex, '').replace(/\(\s*\)/g, '').replace(/[\s()]+$/g, '').trim();
    const displayBio = cleanBio ? commonLabel(cleanBio) : t('default_bio');

    const badges = [];
    if (worker._proxBadge) badges.push(worker._proxBadge);
    if (worker.isEmergency && badges.length < 2) badges.push(`<span class="wc-badge badge-emg">${escapeHtml(t('badge_emergency'))}</span>`);
    if (worker.acceptsWallet && badges.length < 2) badges.push(`<span class="wc-badge badge-wallet">${escapeHtml(t('badge_wallet'))}</span>`);

    return `
      <article class="worker-card" data-wid="${escapeHtml(worker.id)}">
        <div class="wc-top">
          <div class="wc-identity">
            <div class="worker-avatar">${escapeHtml(iconEmoji)}</div>
            <div class="wc-title-wrap">
              <h3 class="wc-name" dir="auto" title="${escapeHtml(nameLabel(worker.name))}">${escapeHtml(nameLabel(worker.name))}</h3>
              <div class="wc-sub-meta">
                <span class="wc-job-text">${escapeHtml(catLabel(worker.job || ''))}</span>
                ${ratingBadgeHtml}
              </div>
            </div>
          </div>

          <div class="wc-top-icons">
            <button type="button" class="wc-mini-icon-btn" data-act="share" title="${escapeHtml(t('det_share'))}" aria-label="${escapeHtml(t('det_share'))}">
              <i class="fa-solid fa-share-nodes"></i>
            </button>
            <button type="button" class="wc-mini-icon-btn ${isFav ? 'fav-active' : ''}" data-act="fav" title="${escapeHtml(t('cat_favs'))}" aria-label="${escapeHtml(t('cat_favs'))}">
              <i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
            </button>
          </div>
        </div>

        <div class="wc-info-row">
          <div class="wc-area-text" dir="auto" title="${escapeHtml(displayArea)}">
            <i class="fa-solid fa-location-dot" style="color:#e63946; flex-shrink:0;"></i>
            <span>${escapeHtml(displayArea)}</span>
          </div>
          ${badges.length ? `<div class="wc-badges-row">${badges.join('')}</div>` : ''}
        </div>

        <div class="worker-bio-line" dir="auto">${escapeHtml(displayBio)}</div>

        <div class="wc-actions">
          <button type="button" class="wc-btn wc-btn-call" data-act="call" ${hasAnyCall ? '' : 'disabled'}>
            <i class="fa-solid fa-phone"></i> <span>${escapeHtml(t('btn_call'))}</span>
          </button>
          <button type="button" class="wc-btn wc-btn-wa" data-act="wa" ${hasAnyWa ? '' : 'disabled'}>
            <i class="fa-brands fa-whatsapp"></i> <span>${escapeHtml(t('btn_wa'))}</span>
          </button>
          <button type="button" class="wc-btn wc-btn-more" data-act="details">
            <i class="fa-solid fa-circle-info"></i> <span>${escapeHtml(t('btn_more'))}</span>
          </button>
        </div>
      </article>
    `;
  }).join("");
}

workersList?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('[data-wid]');
  if (!card) return;
  const wId = card.getAttribute('data-wid');
  const worker = allWorkers.find(w => w.id === wId);
  if (!worker) return;
  const act = btn.getAttribute('data-act');

  if (act === 'call') window.handleContactClick(wId, 'call');
  else if (act === 'wa') window.handleContactClick(wId, 'wa');
  else if (act === 'details') window.openWorkerDetailsModal(wId);
  else if (act === 'fav') window.toggleFavorite(wId);
  else if (act === 'share') window.shareWorkerCard(wId);
  else if (act === 'rate') window.openRatingModal(wId, worker.name);
});

// =========================================================================
// 8. الفلترة والبحث
// =========================================================================
function filterWorkers(resetPage = true) {
  if (resetPage) visibleCount = PAGE_SIZE;

  const rawSearch = searchInput ? searchInput.value.trim() : "";
  if (rawSearch) expandSearchBar();
  const normSearch = normalizeArabic(rawSearch);
  const favs = getFavorites();

  const filtered = allWorkers.filter(w => {
    let matchesCategory = false;
    if (currentCategory === "all") matchesCategory = true;
    else if (currentCategory === "favs") matchesCategory = favs.includes(w.id);
    else if (currentCategory === "emergency") matchesCategory = Boolean(w.isEmergency);
    else if (currentCategory === "wallet") matchesCategory = Boolean(w.acceptsWallet);
    else matchesCategory = (w.category === currentCategory);

    if (!matchesCategory) return false;
    if (!matchesQuickArea(w.area, currentAreaFilter)) return false;
    if (!normSearch) return true;

    const catObj = allCategories.find(c => c.id === w.category);
    const catAr = catObj ? catObj.name : "";
    const catEn = catObj ? catLabel(catObj.name) : "";
    const searchable = normalizeArabic(`${w.name || ""} ${w.job || ""} ${w.area || ""} ${w.bio || ""} ${catAr} ${catEn}`);
    return searchable.includes(normSearch);
  });

  renderWorkers(filtered);
}

searchInput?.addEventListener("input", () => filterWorkers(true));
areaQuickFilter?.addEventListener("change", () => {
  currentAreaFilter = areaQuickFilter.value || "all";
  filterWorkers(true);
});

// =========================================================================
// 9. التقييمات والآراء والمقترحات (محمية من التكرار على مستوى Firestore)
// =========================================================================
document.querySelectorAll(".quick-tag-chip").forEach(chip => {
  chip.addEventListener("click", () => {
    chip.classList.toggle("selected");
    const commentBox = document.getElementById("rComment");
    if (!commentBox) return;
    const tagText = (chip.textContent || "").trim();
    if (chip.classList.contains("selected")) {
      commentBox.value = commentBox.value ? `${commentBox.value} - ${tagText}` : tagText;
    } else {
      commentBox.value = commentBox.value.replace(tagText, "").replace(/^\s*-\s*|\s*-\s*$/g, "").replace(/\s*-\s*-\s*/g, " - ").trim();
    }
  });
});

window.openRatingModal = function(workerId, workerName, fromModalId = null) {
  if (!currentUser) {
    pendingAction = { type: 'rate', workerId, workerName };
    if (fromModalId) window.switchAzModal(fromModalId, "loginModal");
    else window.openAzModal("loginModal");
    return;
  }
  const ratedList = JSON.parse(localStorage.getItem("ezwetna_rated_workers") || "[]");
  if (ratedList.includes(workerId)) {
    if (fromModalId) window.closeAzModal(fromModalId, false);
    showToast(t('toast_already_rated'), 3000);
    return;
  }
  document.getElementById("rateWorkerId").value = workerId;
  document.getElementById("ratingWorkerTitle").textContent = `${t('rate_title_pre')} ${nameLabel(workerName || '')}`;
  document.querySelectorAll(".quick-tag-chip").forEach(c => c.classList.remove("selected"));
  const commentBox = document.getElementById("rComment");
  if (commentBox) commentBox.value = "";
  autoFillSavedPhone();
  if (fromModalId) window.switchAzModal(fromModalId, "ratingModal");
  else window.openAzModal("ratingModal");
};

const modeRatingBtn = document.getElementById("modePlatformRatingBtn");
const modeSugBtn = document.getElementById("modePlatformSugBtn");
const feedbackTypeInput = document.getElementById("feedbackEntryType");
const platformStarsGroup = document.getElementById("platformStarsGroup");
const sugModalHeaderTitle = document.getElementById("sugModalHeaderTitle");
const popupSugText = document.getElementById("popupSugText");
const popupSugBtn = document.getElementById("popupSugBtn");

if (modeRatingBtn && modeSugBtn) {
  modeRatingBtn.addEventListener("click", () => {
    modeRatingBtn.classList.add("active");
    modeSugBtn.classList.remove("active");
    if (feedbackTypeInput) feedbackTypeInput.value = "rating";
    if (platformStarsGroup) platformStarsGroup.style.display = "block";
    if (sugModalHeaderTitle) sugModalHeaderTitle.textContent = t('sug_hdr_rate');
    if (popupSugText) popupSugText.placeholder = t('sug_ph_rate');
    if (popupSugBtn) popupSugBtn.textContent = t('sug_btn_rate');
  });

  modeSugBtn.addEventListener("click", () => {
    modeSugBtn.classList.add("active");
    modeRatingBtn.classList.remove("active");
    if (feedbackTypeInput) feedbackTypeInput.value = "suggestion";
    if (platformStarsGroup) platformStarsGroup.style.display = "none";
    if (sugModalHeaderTitle) sugModalHeaderTitle.textContent = t('sug_hdr_msg');
    if (popupSugText) popupSugText.placeholder = t('sug_ph_msg');
    if (popupSugBtn) popupSugBtn.textContent = t('sug_btn_msg');
  });
}

function triggerSuggestionModal(fromModalId = null) {
  if (!currentUser) {
    pendingAction = { type: 'suggestion' };
    if (fromModalId) window.switchAzModal(fromModalId, "loginModal");
    else window.openAzModal("loginModal");
  } else {
    autoFillSavedPhone();
    if (fromModalId) window.switchAzModal(fromModalId, "sugModal");
    else window.openAzModal("sugModal");
  }
}

async function openPlatformReviewsModal(fromModalId = null) {
  document.getElementById("viewReviewsTitle").innerHTML = `<i class="fa-solid fa-star" style="color:#f59e0b;"></i> ${escapeHtml(t('nav_reviews'))}`;
  const container = document.getElementById("reviewsContainer");
  container.innerHTML = `<div style="text-align:center; color:#64748b; padding:20px;">${escapeHtml(t('loading'))}</div>`;
  if (fromModalId) window.switchAzModal(fromModalId, "viewReviewsModal");
  else window.openAzModal("viewReviewsModal");

  try {
    const q = query(collection(db, "suggestions"), where("status", "==", "approved"));
    const snap = await getDocs(q);
    const ratingsOnly = [];
    snap.forEach(d => {
      const item = d.data();
      if (item.type !== "suggestion" && item.type !== "report") ratingsOnly.push(item);
    });

    if (ratingsOnly.length === 0) {
      container.innerHTML = `
        <div style="text-align:center; padding:20px;">
          <p style="color:#64748b; font-size:0.88rem; margin-bottom:12px;">${escapeHtml(t('err_no_reviews_plat'))}</p>
          <button type="button" id="firstPlatRateBtn" style="background:var(--accent); color:#fff; border:none; padding:8px 16px; border-radius:20px; font-weight:bold; cursor:pointer; font-size:0.82rem;">${escapeHtml(t('btn_rate_plat_now'))}</button>
        </div>
      `;
      document.getElementById('firstPlatRateBtn')?.addEventListener('click', () => {
        triggerSuggestionModal('viewReviewsModal');
      });
      return;
    }

    container.innerHTML = ratingsOnly.map(s => `
      <div style="border-bottom:1px solid #f1f5f9; padding-bottom:12px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <strong style="color:var(--primary); font-size:0.88rem;">${escapeHtml(s.userName || t('neighbor_fallback'))}</strong>
          <span style="color:#B45309; background:#FEF3C7; padding:2px 8px; border-radius:12px; font-size:0.74rem; font-weight:700;">⭐ ${Number(s.rating || 5)}</span>
        </div>
        <p dir="auto" style="margin:0; font-size:0.84rem; color:#475569; line-height:1.5;">${escapeHtml(s.message)}</p>
      </div>
    `).join("");
  } catch (_) {
    container.innerHTML = `<p style="text-align:center; color:#ef4444; font-size:0.88rem;">${escapeHtml(t('err_generic'))}</p>`;
  }
}

document.getElementById("closeSugModalBtn")?.addEventListener("click", () => {
  window.closeAzModal("sugModal", false);
});

window.addEventListener("load", () => {
  if (window.location.hash === "#feedback") setTimeout(() => triggerSuggestionModal(), 450);
});

document.getElementById("popupSugForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  const entryType = feedbackTypeInput ? feedbackTypeInput.value : "rating";
  const text = document.getElementById("popupSugText").value.trim();
  if (text.length < 2) {
  alert(window.getAzLang && window.getAzLang() === 'en' ? "Please write at least 2 characters." : "برجاء كتابة رسالة من حرفين على الأقل.");
  return;
}

  const rating = entryType === "rating" && document.getElementById("sugStars") ? Number(document.getElementById("sugStars").value) : null;
  const phone = document.getElementById("popupSugPhone") ? document.getElementById("popupSugPhone").value.trim() : "";
  const btn = document.getElementById("popupSugBtn");
  btn.disabled = true; btn.textContent = t('sending');

  try {
    await addDoc(collection(db, "suggestions"), {
      type: entryType,
      message: text,
      rating: rating,
      userId: currentUser.uid,
      userName: currentUser.displayName,
      userPhone: phone || "بدون رقم",
      status: "pending",
      createdAt: serverTimestamp()
    });
    const phoneMsg = phone ? `\n📞 الواتساب: ${phone}` : "";
    if (entryType === "rating") {
      await sendTelegramAlert(`⭐ تقييم جديد للمنصة من (${currentUser.displayName}):\n🌟 النجوم: ${rating}\n💬 الرأي: ${text}${phoneMsg}`);
      showToast(t('toast_plat_rate_sent'));
    } else {
      await sendTelegramAlert(`📩 شكوى / مقترح جديد من (${currentUser.displayName}):\n💬 الرسالة: ${text}${phoneMsg}`);
      showToast(t('toast_sug_sent'));
    }
    document.getElementById("popupSugText").value = "";
    window.closeAzModal("sugModal", false);
    if (window.location.hash === "#feedback") history.replaceState(null, null, ' ');
  } catch (_) {
    alert(t('err_generic'));
  } finally {
    btn.disabled = false;
    btn.textContent = entryType === "rating" ? t('sug_btn_rate') : t('sug_btn_msg');
  }
});

document.getElementById("submitRatingForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  const workerId = document.getElementById("rateWorkerId").value;
  const rating = Number(document.getElementById("rStars").value);
  const comment = document.getElementById("rComment").value.trim();
  if (comment.length < 2) {
  alert(window.getAzLang && window.getAzLang() === 'en' ? "Please write at least 2 characters." : "برجاء كتابة تعليق من حرفين على الأقل.");
  return;
}

  const phone = document.getElementById("rPhone") ? document.getElementById("rPhone").value.trim() : "";

  const workerObj = allWorkers.find(x => x.id === workerId);
  const workerName = workerObj ? workerObj.name : "مقدم خدمة";

  const btn = document.getElementById("submitRateBtn");
  btn.disabled = true; btn.textContent = t('sending');

  try {
    const reviewDocId = `${workerId}_${currentUser.uid}`;
    await setDoc(doc(db, "reviews", reviewDocId), {
      workerId,
      workerName,
      userId: currentUser.uid,
      userName: currentUser.displayName,
      userPhone: phone || "بدون رقم",
      rating,
      comment,
      status: "pending",
      createdAt: serverTimestamp()
    });

    const ratedList = JSON.parse(localStorage.getItem("ezwetna_rated_workers") || "[]");
    if (!ratedList.includes(workerId)) {
      ratedList.push(workerId);
      localStorage.setItem("ezwetna_rated_workers", JSON.stringify(ratedList));
    }
    localStorage.removeItem("ezwetna_last_contacted");
    checkSmartReviewBanner();

    const phoneMsg = phone ? `\n📞 الواتساب: ${phone}` : "";
    await sendTelegramAlert(`⭐ تقييم من الجار (${currentUser.displayName})${phoneMsg}\n🛠️ لـ: ${workerName}\n🌟 النجوم: ${rating}\n💬 الرأي: ${comment}`);
    showToast(t('toast_review_sent'));
    document.getElementById("submitRatingForm").reset();
    window.closeAzModal("ratingModal", false);
  } catch (err) {
    if (err && err.code === 'permission-denied') {
      const ratedList = JSON.parse(localStorage.getItem("ezwetna_rated_workers") || "[]");
      if (!ratedList.includes(workerId)) {
        ratedList.push(workerId);
        localStorage.setItem("ezwetna_rated_workers", JSON.stringify(ratedList));
      }
      window.closeAzModal("ratingModal", false);
      showToast(t('toast_already_rated'), 3200);
    } else {
      alert(t('err_generic'));
    }
  } finally {
    btn.disabled = false;
    btn.textContent = t('rate_submit_btn');
  }
});

window.viewWorkerReviews = async function(workerId, workerName, fromModalId = null) {
  document.getElementById("viewReviewsTitle").innerHTML = `<i class="fa-solid fa-star" style="color:#f59e0b;"></i> ${escapeHtml(t('det_reviews'))}: ${escapeHtml(nameLabel(workerName || ''))}`;
  const container = document.getElementById("reviewsContainer");
  container.innerHTML = `<div style="text-align:center; color:#64748b; padding:20px;">${escapeHtml(t('loading'))}</div>`;
  if (fromModalId) window.switchAzModal(fromModalId, "viewReviewsModal");
  else window.openAzModal("viewReviewsModal");

  try {
    const q = query(collection(db, "reviews"), where("workerId", "==", workerId), where("status", "==", "approved"));
    const snap = await getDocs(q);

    if (snap.empty) {
      container.innerHTML = `
        <div style="text-align:center; padding:20px;">
          <p style="color:#64748b; font-size:0.88rem; margin-bottom:12px;">${escapeHtml(t('err_no_reviews_worker_pre'))}${escapeHtml(nameLabel(workerName || ''))}${escapeHtml(t('err_no_reviews_worker_post'))}</p>
          <button type="button" id="firstWorkerRateBtn" style="background:var(--accent); color:#fff; border:none; padding:8px 16px; border-radius:20px; font-weight:bold; cursor:pointer; font-size:0.82rem;">${escapeHtml(t('btn_write_first_rev'))}</button>
        </div>
      `;
      document.getElementById('firstWorkerRateBtn')?.addEventListener('click', () => {
        window.openRatingModal(workerId, workerName, 'viewReviewsModal');
      });
      return;
    }

    const items = [];
    snap.forEach(docSnap => items.push(docSnap.data()));
    container.innerHTML = items.map(r => `
      <div style="border-bottom:1px solid #f1f5f9; padding-bottom:12px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <strong style="color:var(--primary); font-size:0.88rem;">${escapeHtml(r.userName || t('neighbor_fallback'))}</strong>
          <span style="color:#B45309; background:#FEF3C7; padding:2px 8px; border-radius:12px; font-size:0.74rem; font-weight:700;">⭐ ${Number(r.rating || 5)}</span>
        </div>
        <p dir="auto" style="margin:0; font-size:0.84rem; color:#475569; line-height:1.5;">${escapeHtml(r.comment)}</p>
      </div>
    `).join("");
  } catch (_) {
    container.innerHTML = `<p style="text-align:center; color:#ef4444; font-size:0.88rem;">${escapeHtml(t('err_generic'))}</p>`;
  }
};

// =========================================================================
// 10. تثبيت PWA + البرجر منيو + شريط التنقل + حسابي + اللغة
// =========================================================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

let deferredPrompt;
const installAppBtn = document.getElementById('installAppBtn');
const menuInstallBtn = document.getElementById('menuInstallBtn');
const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
const isInStandaloneMode = ('standalone' in window.navigator && window.navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches;

function setInstallButtonsVisible(visible) {
  if (installAppBtn) installAppBtn.style.display = visible ? 'inline-flex' : 'none';
  if (menuInstallBtn) menuInstallBtn.style.display = visible ? 'flex' : 'none';
}

if (isIos && !isInStandaloneMode) setInstallButtonsVisible(true);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  setInstallButtonsVisible(true);
});

async function triggerInstallApp() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt = null;
    setInstallButtonsVisible(false);
  } else if (isIos) {
    alert(t('ios_install_guide'));
  }
}

installAppBtn?.addEventListener('click', triggerInstallApp);

const subtleTrustBar = document.getElementById('subtleTrustBar');
if (subtleTrustBar && localStorage.getItem('az_dismissed_trust_v5') === '1') {
  subtleTrustBar.style.display = 'none';
}
document.getElementById('dismissTrustBarBtn')?.addEventListener('click', () => {
  if (subtleTrustBar) subtleTrustBar.style.display = 'none';
  try { localStorage.setItem('az_dismissed_trust_v5', '1'); } catch (_) {}
});

if (window.applyAzLanguage) window.applyAzLanguage(window.getAzLang());
window.addEventListener('azwetna-lang-change', () => {
  syncSearchPlaceholder();
  renderCategoriesUI();
  renderPromoBanners();
  filterWorkers(false);
  checkSmartReviewBanner();
  if (openDetailWorkerId) window.openWorkerDetailsModal(openDetailWorkerId, true);
});

document.addEventListener("DOMContentLoaded", () => {
  const navFavsBtn = document.getElementById("navFavsBtn");
  const navJoinBtn = document.getElementById("navJoinBtn");
  const navProfileBtn = document.getElementById("navProfileBtn");
  const navMenuBtn = document.getElementById("navMenuBtn");

  const moreMenuModal = document.getElementById("moreMenuModal");
  const closeMoreMenuBtn = document.getElementById("closeMoreMenuBtn");
  const menuLangBtn = document.getElementById("menuLangBtn");
  const menuReviewsBtn = document.getElementById("menuReviewsBtn");
  const menuFeedbackBtn = document.getElementById("menuFeedbackBtn");
  const menuShareBtn = document.getElementById("menuShareBtn");

  const profileModal = document.getElementById("profileModalOverlay");
  const closeProfileModal = document.getElementById("closeProfileModal");
  const saveProfileBtn = document.getElementById("saveProfileBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const userPhoneInput = document.getElementById("userSavedPhone");
  const userAddressInput = document.getElementById("userSavedAddress");

  const profileSavedView = document.getElementById("profileSavedView");
  const profileFormView = document.getElementById("profileFormView");
  const displaySavedAddress = document.getElementById("displaySavedAddress");
  const displaySavedPhone = document.getElementById("displaySavedPhone");
  const editSavedProfileBtn = document.getElementById("editSavedProfileBtn");
  const clearSavedProfileBtn = document.getElementById("clearSavedProfileBtn");

  // البرجر منيو (المزيد)
  navMenuBtn?.addEventListener("click", () => window.openAzModal("moreMenuModal"));
  closeMoreMenuBtn?.addEventListener("click", () => window.closeAzModal("moreMenuModal", false));
  moreMenuModal?.addEventListener("click", (e) => {
    if (e.target === moreMenuModal) window.closeAzModal("moreMenuModal", false);
  });

  menuLangBtn?.addEventListener("click", () => {
    if (window.applyAzLanguage) {
      window.applyAzLanguage(window.getAzLang() === 'ar' ? 'en' : 'ar');
    }
  });
  menuReviewsBtn?.addEventListener("click", () => openPlatformReviewsModal("moreMenuModal"));
  menuFeedbackBtn?.addEventListener("click", () => triggerSuggestionModal("moreMenuModal"));
  menuShareBtn?.addEventListener("click", () => {
    window.closeAzModal("moreMenuModal", false);
    triggerShareApp();
  });
  menuInstallBtn?.addEventListener("click", () => {
    window.closeAzModal("moreMenuModal", false);
    triggerInstallApp();
  });

  // روابط الفوتر
  document.getElementById("footerCatsBtn")?.addEventListener("click", () => window.openAzModal("allCategoriesModal"));
  document.getElementById("footerReviewsBtn")?.addEventListener("click", () => openPlatformReviewsModal());
  document.getElementById("footerFeedbackBtn")?.addEventListener("click", () => triggerSuggestionModal());

  function renderProfileModalState(forceEdit = false) {
    const savedAddr = (localStorage.getItem("ezwetna_user_address") || "").trim();
    const savedPh = (localStorage.getItem("ezwetna_user_phone") || "").trim();

    if (!forceEdit && (savedAddr || savedPh)) {
      if (profileSavedView) profileSavedView.style.display = "block";
      if (profileFormView) profileFormView.style.display = "none";
      if (displaySavedAddress) displaySavedAddress.textContent = savedAddr || t('not_set');
      if (displaySavedPhone) displaySavedPhone.textContent = savedPh || t('not_recorded');
    } else {
      if (profileSavedView) profileSavedView.style.display = "none";
      if (profileFormView) profileFormView.style.display = "block";
      if (userAddressInput) userAddressInput.value = savedAddr;
      if (userPhoneInput) userPhoneInput.value = savedPh;
    }
  }

  function openAddressModal(forceEdit = false) {
    if (!profileModal) return;
    renderProfileModalState(forceEdit);
    window.openAzModal("profileModalOverlay");
  }

  editSavedProfileBtn?.addEventListener("click", () => renderProfileModalState(true));
  clearSavedProfileBtn?.addEventListener("click", () => {
    if (confirm(t('confirm_clear_profile'))) {
      localStorage.removeItem("ezwetna_user_address");
      localStorage.removeItem("ezwetna_user_phone");
      updateAddressPromptUI();
      renderProfileModalState(true);
      filterWorkers(false);
    }
  });

  document.getElementById("openAddressSetupBtn")?.addEventListener("click", () => openAddressModal(true));
  document.getElementById("dismissAddressPromptBtn")?.addEventListener("click", () => {
    sessionStorage.setItem("ezwetna_dismissed_addr_prompt", "1");
    updateAddressPromptUI();
  });

  navFavsBtn?.addEventListener("click", () => {
    const nextCat = currentCategory === "favs" ? "all" : "favs";
    window.selectCategory(nextCat);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  navJoinBtn?.addEventListener("click", () => { window.location.href = "register.html"; });
  navProfileBtn?.addEventListener("click", () => openAddressModal(false));
  closeProfileModal?.addEventListener("click", () => window.closeAzModal("profileModalOverlay", false));
  profileModal?.addEventListener("click", (e) => {
    if (e.target === profileModal) window.closeAzModal("profileModalOverlay", false);
  });

  saveProfileBtn?.addEventListener("click", () => {
    if (userPhoneInput) {
      let cleanPh = userPhoneInput.value.trim()
        .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
        .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
        .replace(/[^0-9]/g, "");
      if (cleanPh.startsWith("0020")) cleanPh = cleanPh.slice(3);
      else if (cleanPh.startsWith("20") && cleanPh.length === 12) cleanPh = cleanPh.slice(1);

      if (cleanPh && (cleanPh.length !== 11 || !cleanPh.startsWith("01"))) {
        alert(`${t('alert_bad_phone_pre')}${cleanPh.length}${t('alert_bad_phone_post')}`);
        userPhoneInput.focus();
        return;
      }
      localStorage.setItem("ezwetna_user_phone", cleanPh);
    }
    const addrVal = userAddressInput ? userAddressInput.value.trim() : "";
    localStorage.setItem("ezwetna_user_address", addrVal);
    if (addrVal) trackUserRegionSelection(addrVal);
    updateAddressPromptUI();
    renderProfileModalState(false);
    filterWorkers(true);
    showToast(t('toast_area_saved'), 2800);
  });

  logoutBtn?.addEventListener("click", async () => {
    if (!currentUser) return;
    try {
      await signOut(auth);
      showToast(t('toast_logout_ok'));
      window.closeAzModal("profileModalOverlay", false);
    } catch (_) {
      alert(t('err_generic'));
    }
  });

  bindPromoSliderControls();
});

updateAddressPromptUI();
trackVisitOncePerSession();
loadPromoBanners();
initDirectoryData();

['reportModal', 'allCategoriesModal', 'contactChooserModal', 'cardViewerModal', 'loginModal', 'sugModal', 'ratingModal', 'viewReviewsModal'].forEach((mId) => {
  const el = document.getElementById(mId);
  if (el) {
    el.addEventListener('click', (e) => {
      if (e.target === el) window.closeAzModal(mId, false);
    });
  }
});
