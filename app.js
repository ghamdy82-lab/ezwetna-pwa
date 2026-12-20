/*
 * Azwetna Platform - Core Application Logic (v5.3)
 * Designed & Developed by: Webify Solutions © 2026
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, getDocs, addDoc, query, where, serverTimestamp, doc, updateDoc, setDoc, increment
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-analytics.js";

const TELEGRAM_PROXY_URL = "https://azwetna-alerts.ghamdy82.workers.dev";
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

// تفعيل Firebase Analytics بأمان (بدون تعطيل التطبيق لو فيه AdBlocker)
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
// يمنع خروج التطبيق عند الضغط على زر الرجوع أثناء فتح أي نافذة
// =========================================================================
const CLASS_MODALS = new Set(['workerDetailsModal', 'profileModalOverlay']);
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
  if (existingIdx !== -1) openModalStack.splice(existingIdx, 1);
  openModalStack.push(id);
  try {
    window.history.pushState({ azModal: id }, '');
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
// 1. الحالة العامة + إحصائيات الزوار الخفيفة + تسجيل البحث الفارغ
// =========================================================================
let allWorkers = [];
let allCategories = [];
let currentCategory = "all";
let currentAreaFilter = "all";
let currentUser = null;
let pendingAction = null; // Object: { type, workerId, workerName }
let openDetailWorkerId = null;
const PAGE_SIZE = 12;
let visibleCount = PAGE_SIZE;

// تسجيل زيارة واحدة لكل جلسة (لا يستهلك باقة Firestore)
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
    .replace(/اولي|اول/g, "1")
    .replace(/تانيه|ثانيه|تاني|ثاني/g, "2")
    .replace(/تالته|ثالثه|تالت|ثالث/g, "3")
    .replace(/رابعه|رابع/g, "4")
    .replace(/خامسه|خامس/g, "5")
    .replace(/سادسه|سادس/g, "6")
    .replace(/سابعه|سابع/g, "7")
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
      return { rank: (userLoc.subZone && workerLoc.subZone && userLoc.subZone === workerLoc.subZone) ? 0 : 1, badgeHTML: `<span class="wc-badge badge-exact">${escapeHtml(t('badge_exact'))}</span>` };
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
  // لو مقدم الخدمة كاتب إنه بيغطي التجمعات والقطامية كلها يظهر في الكل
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
  const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(p1);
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
// 3. التواصل + نسخ الرقم + بعت إيصال تحويل (محفظة / إنستاباي) بدون حفظ الرقم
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
  const msg = encodeURIComponent(
    `السلام عليكم أ/ ${worker.name || ''}،\nده إيصال التحويل بتاع شغل النهارده 🧾✅\n— عن طريق تطبيق «عَزْوَتْنَا» (دليل التجمعات والقطامية)`
  );
  window.open(`https://wa.me/${formatWaNumber(targetWa)}?text=${msg}`, '_blank', 'noopener,noreferrer');
};

window.shareReceiptImageFile = async function(workerId, file) {
  if (!file) return;
  const worker = allWorkers.find(w => w.id === workerId);
  const wName = worker ? (worker.name || '') : '';
  const shareText = `إيصال التحويل لـ أ/ ${wName} 🧾✅ — عن طريق تطبيق «عَزْوَتْنَا»`;
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: `إيصال تحويل — ${wName}`,
        text: shareText
      });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  showToast(t('toast_receipt_share_fallback'), 4000);
  setTimeout(() => window.sendPaymentReceiptWa(workerId), 350);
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

window.handleContactClick = function(workerId, mode) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;

  const cleanPhone1 = (worker.phone || '').replace(/[^0-9]/g, '');
  const cleanPhone2 = (worker.phone2 || '').replace(/[^0-9]/g, '');

  const p1Call = worker.phone1Call !== undefined ? worker.phone1Call : Boolean(cleanPhone1);
  const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(cleanPhone1);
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
      setTimeout(() => { window.location.href = `tel:${options[0].num}`; }, 220);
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
// 4. درج التفاصيل الكامل (Bottom Sheet) — يخلّي الكارت نضيف وكل المميزات هنا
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

window.openWorkerDetailsModal = function(workerId) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;
  openDetailWorkerId = workerId;

  const modal = document.getElementById('workerDetailsModal');
  const content = document.getElementById('workerDetailsContent');
  if (!modal || !content) return;

  const iconEmoji = getProfessionIcon(worker);
  const ratingVal = Number(worker.rating || 5.0).toFixed(1);
  const ratingCount = worker.ratingsCount || 0;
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
  const hasCard = Boolean(worker.cardImage || worker.photoUrl);

  const cleanPhone1 = (worker.phone || '').replace(/[^0-9]/g, '');
  const cleanPhone2 = (worker.phone2 || '').replace(/[^0-9]/g, '');
  const p1Call = worker.phone1Call !== undefined ? worker.phone1Call : Boolean(cleanPhone1);
  const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(cleanPhone1);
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
        <input type="file" id="detReceiptFileInput" accept="image/*" style="display:none;">
        <button type="button" id="detAttachReceiptBtn" class="wallet-btn wallet-btn-attach" style="width:100%; margin-top:8px;">
          ${escapeHtml(t('det_attach_receipt'))}
        </button>
      </div>
    ` : `
      <div class="quick-phone-box">
        <div class="quick-phone-title">${escapeHtml(t('det_quick_phone_title'))}</div>
        <div class="quick-phone-pill">
          <span style="font-size:0.74rem; color:#475569;">${escapeHtml(t('det_quick_phone_lbl'))}</span>
          <span dir="ltr">${escapeHtml(transferNum)}</span>
        </div>
        <div class="wallet-actions-row">
          <button type="button" id="detCopyNumBtn" class="wallet-btn" style="background:#fff; color:var(--primary); border:1px solid #cbd5e1;">${escapeHtml(t('det_copy_num'))}</button>
          <button type="button" id="detAttachReceiptBtn" class="wallet-btn wallet-btn-receipt">${escapeHtml(t('det_attach_receipt'))}</button>
        </div>
        <input type="file" id="detReceiptFileInput" accept="image/*" style="display:none;">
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
            <span class="wc-star-pill"><i class="fa-solid fa-star" style="color:#f59e0b; font-size:0.65rem;"></i> ${ratingVal} (${ratingCount})</span>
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

    <!-- أزرار الاتصال والواتساب المباشرة -->
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
      <button type="button" id="detCallBtn" class="wc-btn wc-btn-call" style="height:40px;" ${hasAnyCall ? '' : 'disabled'}>
        <i class="fa-solid fa-phone"></i> <span>${escapeHtml(t('btn_call'))}</span>
      </button>
      <button type="button" id="detWaBtn" class="wc-btn wc-btn-wa" style="height:40px;" ${hasAnyWa ? '' : 'disabled'}>
        <i class="fa-brands fa-whatsapp"></i> <span>${escapeHtml(t('btn_wa'))}</span>
      </button>
    </div>

    <!-- صندوق المحفظة (اختياري للمشتركين فقط) أو النسخ السريع للرقم -->
    ${paymentSectionHtml}

    <!-- باقي الإجراءات (الكارت / الرابط / التقييم / الآراء / المشاركة) -->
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

  const receiptFileInp = document.getElementById('detReceiptFileInput');
  document.getElementById('detAttachReceiptBtn')?.addEventListener('click', () => receiptFileInp?.click());
  receiptFileInp?.addEventListener('change', (ev) => {
    const f = ev.target.files?.[0];
    if (f) window.shareReceiptImageFile(worker.id, f);
    ev.target.value = '';
  });

  document.getElementById('detRateBtn')?.addEventListener('click', () => {
    closeWorkerDetailsModal();
    window.openRatingModal(worker.id, worker.name);
  });
  document.getElementById('detReviewsBtn')?.addEventListener('click', () => {
    closeWorkerDetailsModal();
    window.viewWorkerReviews(worker.id, worker.name);
  });
  document.getElementById('detCardBtn')?.addEventListener('click', () => window.openWorkerCardModal(worker.id));
  document.getElementById('detShareBtn')?.addEventListener('click', () => window.shareWorkerCard(worker.id));
  document.getElementById('detReportBtn')?.addEventListener('click', () => {
    closeWorkerDetailsModal();
    openReportModal(worker.id, worker.name);
  });

  window.openAzModal('workerDetailsModal');
};

function closeWorkerDetailsModal() {
  window.closeAzModal('workerDetailsModal', false);
}

// إغلاق درج التفاصيل بالضغط خارج الكارت
document.getElementById('workerDetailsModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'workerDetailsModal') closeWorkerDetailsModal();
});

// =========================================================================
// 5. الإبلاغ السريع عن مشكلة / رقم لا يرد
// =========================================================================
function openReportModal(workerId, workerName) {
  const modal = document.getElementById('reportModal');
  if (!modal) return;
  document.getElementById('reportWorkerId').value = workerId;
  document.getElementById('reportWorkerName').value = workerName || '';
  document.getElementById('reportWorkerLabel').textContent = `${nameLabel(workerName || '')} — ${t('report_sub')}`;
  document.getElementById('reportNote').value = '';
  window.openAzModal('reportModal');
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
    showToast('✅ شكراً ليك! وصلنا البلاغ وهنراجعه فوراً.', 3200);
  } catch (_) {
    alert("تعذر إرسال البلاغ حالياً، حاول مرة أخرى.");
  } finally {
    btn.disabled = false;
  }
});

// =========================================================================
// 6. التقييم الذكي بعد التواصل + الكارت + المفضلة + تسجيل الدخول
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
  if (document.visibilityState === "visible") checkSmartReviewBanner();
});

window.openWorkerCardModal = function(workerId) {
  const worker = allWorkers.find(w => w.id === workerId);
  if (!worker) return;
  const cardData = worker.cardImage || worker.photoUrl;
  if (!cardData) return;

  const modal = document.getElementById("cardViewerModal");
  const title = document.getElementById("cardModalTitle");
  const img = document.getElementById("cardModalImg");
  const downloadBtn = document.getElementById("downloadCardBtn");

  if (title) title.textContent = `🪪 ${nameLabel(worker.name)}`;
  if (img) img.src = cardData;
  if (downloadBtn) {
    downloadBtn.href = cardData;
    downloadBtn.download = `azwetna-${(worker.name || 'card').replace(/\s+/g, '-')}.jpg`;
  }
  if (modal) window.openAzModal("cardViewerModal");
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
    window.closeAzModal("loginModal", false);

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
      window.openAzModal("sugModal");
    } else if (pendingAction && pendingAction.type === 'rate') {
      window.openRatingModal(pendingAction.workerId, pendingAction.workerName);
    }
    pendingAction = null;
  } else {
    if (navAvatar && navAvatarContainer) {
      navAvatar.src = "https://cdn-icons-png.flaticon.com/512/149/149071.png";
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
    alert("تعذر تسجيل الدخول، تأكد من فتح الموقع عبر الرابط الرسمي.");
  }
}

document.getElementById("googleLoginBtn")?.addEventListener("click", handleGoogleSignIn);
document.getElementById("profileGoogleLoginBtn")?.addEventListener("click", handleGoogleSignIn);

// =========================================================================
// 7. التصنيفات + الكروت الموحّدة الهادية + كاش موفر للقراءات
// =========================================================================
const workersList = document.getElementById("workersList");
const searchInput = document.getElementById("searchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const areaQuickFilter = document.getElementById("areaQuickFilter");
const categoriesBar = document.getElementById("categoriesBar");

window.selectCategory = function(catId) {
  currentCategory = catId;
  visibleCount = PAGE_SIZE;
  window.closeAzModal("allCategoriesModal", false);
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
  const topQuickCats = sortedCats.filter(c => (counts[c.id] || 0) > 0).slice(0, 4);

  const selectedCatObj = allCategories.find(c => c.id === currentCategory);
  if (selectedCatObj && !topQuickCats.some(c => c.id === selectedCatObj.id)) {
    topQuickCats.unshift(selectedCatObj);
  }

  categoriesBar.innerHTML = `
    <button type="button" class="cat-pill ${currentCategory === 'all' ? 'active' : ''}" data-cat-pick="all">
      ${escapeHtml(t('cat_all'))} <span class="cat-count-badge">${allWorkers.length}</span>
    </button>
    <button type="button" class="cat-pill ${currentCategory === 'emergency' ? 'active' : ''}" data-cat-pick="emergency">
      ${escapeHtml(t('cat_emergency'))} <span class="cat-count-badge">${emgCount}</span>
    </button>
    ${walletCount > 0 ? `
      <button type="button" class="cat-pill ${currentCategory === 'wallet' ? 'active' : ''}" data-cat-pick="wallet">
        ${escapeHtml(t('cat_wallet'))} <span class="cat-count-badge">${walletCount}</span>
      </button>
    ` : ''}
    ${topQuickCats.map(cat => `
      <button type="button" class="cat-pill ${currentCategory === cat.id ? 'active' : ''}" data-cat-pick="${escapeHtml(cat.id)}">
        ${escapeHtml(cat.icon || '🛠️')} ${escapeHtml(catLabel(cat.name))} <span class="cat-count-badge">${counts[cat.id] || 0}</span>
      </button>
    `).join("")}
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

const CACHE_KEY = 'azwetna_dir_cache_v5';
const CACHE_TTL_MS = 5 * 60 * 1000;

async function initDirectoryData() {
  // محاولة العرض الفوري من كاش الجلسة (5 دقايق) لتوفير قراءات Firestore وسرعة فورية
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
    workerSnap.forEach(d => allWorkers.push({ id: d.id, ...d.data() }));

    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({
        ts: Date.now(),
        categories: allCategories,
        workers: allWorkers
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
    return { ...w, _proxRank: prox.rank, _proxBadge: prox.badgeHTML };
  });

  // ترتيب ذكي: لو عنده منطقة -> الأقرب أولاً ثم التقييم، ولو معندوش -> الأعلى تقييماً والأكثر تفاعلاً
  enriched.sort((a, b) => {
    if (savedAddress && a._proxRank !== b._proxRank) return a._proxRank - b._proxRank;
    const rDiff = (Number(b.rating) || 5) - (Number(a.rating) || 5);
    if (rDiff !== 0) return rDiff;
    const cDiff = (b.ratingsCount || 0) - (a.ratingsCount || 0);
    if (cDiff !== 0) return cDiff;
    return ((b.callClicks || 0) + (b.waClicks || 0)) - ((a.callClicks || 0) + (a.waClicks || 0));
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
    const p1Wa = worker.phone1Wa !== undefined ? worker.phone1Wa : Boolean(cleanPhone1);
    const p2Call = worker.phone2Call !== undefined ? worker.phone2Call : Boolean(cleanPhone2);
    const p2Wa = worker.phone2Wa !== undefined ? worker.phone2Wa : false;

    const hasAnyCall = (cleanPhone1 && p1Call) || (cleanPhone2 && p2Call);
    const hasAnyWa = (cleanPhone1 && p1Wa) || (cleanPhone2 && p2Wa);

    const iconEmoji = getProfessionIcon(worker);
    const ratingVal = Number(worker.rating || 5.0).toFixed(1);
    const isFav = favs.includes(worker.id);
    const rawArea = (worker.area || '').trim();
    const displayArea = (!rawArea || rawArea === 'لا يوجد' || rawArea === 'لايوجد') ? t('default_area') : areaLabel(rawArea);
    const cleanBio = (worker.bio || '').replace(urlRegex, '').replace(/\(\s*\)/g, '').replace(/[\s()]+$/g, '').trim();
    const displayBio = cleanBio ? commonLabel(cleanBio) : t('default_bio');

    // أقصى عدد شارات في سطر المنطقة = 2 بس عشان الكارت يفضل رايق ومقاسه ثابت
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
                <span class="wc-star-pill" data-act="rate">
                  <i class="fa-solid fa-star" style="color:#f59e0b; font-size:0.64rem;"></i> ${ratingVal}
                </span>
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

// Event Delegation آمن تماماً ضد XSS على كل الكروت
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
// 8. الفلترة والبحث (البحث يعمل داخل القسم المختار + فلتر المنطقة السريع)
// =========================================================================
function filterWorkers(resetPage = true) {
  if (resetPage) visibleCount = PAGE_SIZE;

  const rawSearch = searchInput ? searchInput.value.trim() : "";
  if (clearSearchBtn) clearSearchBtn.style.display = rawSearch ? "inline-flex" : "none";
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
clearSearchBtn?.addEventListener("click", () => {
  if (searchInput) searchInput.value = "";
  filterWorkers(true);
});
areaQuickFilter?.addEventListener("change", () => {
  currentAreaFilter = areaQuickFilter.value || "all";
  filterWorkers(true);
});

// =========================================================================
// 9. التقييمات والآراء والمقترحات (محمية ضد XSS ومنع التكرار)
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

window.openRatingModal = function(workerId, workerName) {
  if (!currentUser) {
    pendingAction = { type: 'rate', workerId, workerName };
    window.openAzModal("loginModal");
    return;
  }
  const ratedList = JSON.parse(localStorage.getItem("ezwetna_rated_workers") || "[]");
  if (ratedList.includes(workerId)) {
    showToast("⭐ إنت قيّمت الكارت ده قبل كده، شكراً لمشاركتك!", 3000);
    return;
  }
  document.getElementById("rateWorkerId").value = workerId;
  document.getElementById("ratingWorkerTitle").textContent = `${t('rate_title_pre')} ${nameLabel(workerName || '')}`;
  document.querySelectorAll(".quick-tag-chip").forEach(c => c.classList.remove("selected"));
  const commentBox = document.getElementById("rComment");
  if (commentBox) commentBox.value = "";
  autoFillSavedPhone();
  window.openAzModal("ratingModal");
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

function triggerSuggestionModal() {
  if (!currentUser) {
    pendingAction = { type: 'suggestion' };
    window.openAzModal("loginModal");
  } else {
    autoFillSavedPhone();
    window.openAzModal("sugModal");
  }
}

document.getElementById("openSugModalBtn")?.addEventListener("click", triggerSuggestionModal);
document.getElementById("closeSugModalBtn")?.addEventListener("click", () => {
  window.closeAzModal("sugModal", false);
});

window.addEventListener("load", () => {
  if (window.location.hash === "#feedback") setTimeout(triggerSuggestionModal, 450);
});

document.getElementById("popupSugForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  const entryType = feedbackTypeInput ? feedbackTypeInput.value : "rating";
  const text = document.getElementById("popupSugText").value.trim();
  const rating = entryType === "rating" && document.getElementById("sugStars") ? Number(document.getElementById("sugStars").value) : null;
  const phone = document.getElementById("popupSugPhone") ? document.getElementById("popupSugPhone").value.trim() : "";
  const btn = document.getElementById("popupSugBtn");
  btn.disabled = true; btn.textContent = "جارٍ الإرسال...";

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
      showToast("✅ تسلم! تقييمك للمنصة وصل بنجاح.");
    } else {
      await sendTelegramAlert(`📩 شكوى / مقترح جديد من (${currentUser.displayName}):\n💬 الرسالة: ${text}${phoneMsg}`);
      showToast("✅ تسلم! رسالتك وصلت لإدارة عزوتنا وهنهتم بيها فوراً.");
    }
    document.getElementById("popupSugText").value = "";
    window.closeAzModal("sugModal", false);
    if (window.location.hash === "#feedback") history.replaceState(null, null, ' ');
  } catch (_) {
    alert("حدث خطأ أثناء الإرسال.");
  } finally {
    btn.disabled = false;
    btn.textContent = entryType === "rating" ? "إرسال تقييم المنصة" : "إرسال الشكوى / المقترح";
  }
});

document.getElementById("openPlatformReviewsBtn")?.addEventListener("click", async () => {
  document.getElementById("viewReviewsTitle").innerHTML = `<i class="fa-solid fa-star" style="color:#f59e0b;"></i> ${escapeHtml(t('nav_reviews'))}`;
  const container = document.getElementById("reviewsContainer");
  container.innerHTML = `<div style="text-align:center; color:#64748b; padding:20px;">${escapeHtml(t('loading'))}</div>`;
  window.openAzModal("viewReviewsModal");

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
          <p style="color:#64748b; font-size:0.88rem; margin-bottom:12px;">كن أول من يشارك رأيه وتقييمه لمنصة عزوتنا!</p>
          <button type="button" id="firstPlatRateBtn" style="background:var(--accent); color:#fff; border:none; padding:8px 16px; border-radius:20px; font-weight:bold; cursor:pointer; font-size:0.82rem;">⭐ قيّم المنصة الآن</button>
        </div>
      `;
      document.getElementById('firstPlatRateBtn')?.addEventListener('click', () => {
        window.closeAzModal('viewReviewsModal', false);
        triggerSuggestionModal();
      });
      return;
    }

    container.innerHTML = ratingsOnly.map(s => `
      <div style="border-bottom:1px solid #f1f5f9; padding-bottom:12px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <strong style="color:var(--primary); font-size:0.88rem;">${escapeHtml(s.userName || 'أحد جيران الحي')}</strong>
          <span style="color:#B45309; background:#FEF3C7; padding:2px 8px; border-radius:12px; font-size:0.74rem; font-weight:700;">⭐ ${Number(s.rating || 5)}</span>
        </div>
        <p style="margin:0; font-size:0.84rem; color:#475569; line-height:1.5;">${escapeHtml(s.message)}</p>
      </div>
    `).join("");
  } catch (_) {
    container.innerHTML = '<p style="text-align:center; color:#ef4444; font-size:0.88rem;">تعذر تحميل التقييمات حالياً.</p>';
  }
});

document.getElementById("submitRatingForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  const workerId = document.getElementById("rateWorkerId").value;
  const rating = Number(document.getElementById("rStars").value);
  const comment = document.getElementById("rComment").value.trim();
  const phone = document.getElementById("rPhone") ? document.getElementById("rPhone").value.trim() : "";

  const workerObj = allWorkers.find(x => x.id === workerId);
  const workerName = workerObj ? workerObj.name : "مقدم خدمة";

  const btn = document.getElementById("submitRateBtn");
  btn.disabled = true; btn.textContent = "جارٍ الإرسال...";

  try {
    await addDoc(collection(db, "reviews"), {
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
    showToast("✅ شكراً لأمانتك! تقييمك وصل وهيفيد كل جيرانك.");
    document.getElementById("submitRatingForm").reset();
    window.closeAzModal("ratingModal", false);
  } catch (_) {
    alert("حدث خطأ أثناء إرسال التقييم.");
  } finally {
    btn.disabled = false;
    btn.textContent = "إرسال التقييم للمراجعة";
  }
});

window.viewWorkerReviews = async function(workerId, workerName) {
  document.getElementById("viewReviewsTitle").innerHTML = `<i class="fa-solid fa-star" style="color:#f59e0b;"></i> ${escapeHtml(t('det_reviews'))}: ${escapeHtml(nameLabel(workerName || ''))}`;
  const container = document.getElementById("reviewsContainer");
  container.innerHTML = `<div style="text-align:center; color:#64748b; padding:20px;">${escapeHtml(t('loading'))}</div>`;
  window.openAzModal("viewReviewsModal");

  try {
    const q = query(collection(db, "reviews"), where("workerId", "==", workerId), where("status", "==", "approved"));
    const snap = await getDocs(q);

    if (snap.empty) {
      container.innerHTML = `
        <div style="text-align:center; padding:20px;">
          <p style="color:#64748b; font-size:0.88rem; margin-bottom:12px;">لسه مفيش تقييمات لـ (${escapeHtml(workerName || '')}).. جربت شغله؟ خليك أول جار يقيّمه!</p>
          <button type="button" id="firstWorkerRateBtn" style="background:var(--accent); color:#fff; border:none; padding:8px 16px; border-radius:20px; font-weight:bold; cursor:pointer; font-size:0.82rem;">⭐ اكتب أول تقييم</button>
        </div>
      `;
      document.getElementById('firstWorkerRateBtn')?.addEventListener('click', () => {
        window.closeAzModal('viewReviewsModal', false);
        window.openRatingModal(workerId, workerName);
      });
      return;
    }

    const items = [];
    snap.forEach(docSnap => items.push(docSnap.data()));
    container.innerHTML = items.map(r => `
      <div style="border-bottom:1px solid #f1f5f9; padding-bottom:12px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <strong style="color:var(--primary); font-size:0.88rem;">${escapeHtml(r.userName || 'جار')}</strong>
          <span style="color:#B45309; background:#FEF3C7; padding:2px 8px; border-radius:12px; font-size:0.74rem; font-weight:700;">⭐ ${Number(r.rating || 5)}</span>
        </div>
        <p style="margin:0; font-size:0.84rem; color:#475569; line-height:1.5;">${escapeHtml(r.comment)}</p>
      </div>
    `).join("");
  } catch (_) {
    container.innerHTML = '<p style="text-align:center; color:#ef4444; font-size:0.88rem;">حدث خطأ في تحميل التقييمات.</p>';
  }
};

// =========================================================================
// 10. تثبيت PWA + شريط التنقل + حسابي + اللغة
// =========================================================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

let deferredPrompt;
const installAppBtn = document.getElementById('installAppBtn');
const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
const isInStandaloneMode = ('standalone' in window.navigator && window.navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches;

if (isIos && !isInStandaloneMode && installAppBtn) installAppBtn.style.display = 'inline-flex';

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (installAppBtn) installAppBtn.style.display = 'inline-flex';
});

installAppBtn?.addEventListener('click', async () => {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt = null;
    installAppBtn.style.display = 'none';
  } else if (isIos) {
    alert("📲 لتثبيت تطبيق (عَزْوَتْنَا) على الآيفون:\n\n1. افتح الرابط في Safari.\n2. اضغط على أيقونة المشاركة (⬆️) أسفل الشاشة.\n3. اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).");
  }
});

// إخفاء شريط التنويه لو الجار قفله
const subtleTrustBar = document.getElementById('subtleTrustBar');
if (subtleTrustBar && localStorage.getItem('az_dismissed_trust_v5') === '1') {
  subtleTrustBar.style.display = 'none';
}
document.getElementById('dismissTrustBarBtn')?.addEventListener('click', () => {
  if (subtleTrustBar) subtleTrustBar.style.display = 'none';
  try { localStorage.setItem('az_dismissed_trust_v5', '1'); } catch (_) {}
});

// تبديل اللغة (عربي / إنجليزي)
if (window.applyAzLanguage) window.applyAzLanguage(window.getAzLang());
document.getElementById('langToggleBtn')?.addEventListener('click', () => {
  if (window.applyAzLanguage) {
    window.applyAzLanguage(window.getAzLang() === 'ar' ? 'en' : 'ar');
  }
});
window.addEventListener('azwetna-lang-change', () => {
  renderCategoriesUI();
  filterWorkers(false);
  checkSmartReviewBanner();
  if (openDetailWorkerId) window.openWorkerDetailsModal(openDetailWorkerId);
});

document.addEventListener("DOMContentLoaded", () => {
  const navFavsBtn = document.getElementById("navFavsBtn");
  const navShareBtn = document.getElementById("navShareBtn");
  const navJoinBtn = document.getElementById("navJoinBtn");
  const navProfileBtn = document.getElementById("navProfileBtn");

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

  function renderProfileModalState(forceEdit = false) {
    const savedAddr = (localStorage.getItem("ezwetna_user_address") || "").trim();
    const savedPh = (localStorage.getItem("ezwetna_user_phone") || "").trim();

    if (!forceEdit && (savedAddr || savedPh)) {
      if (profileSavedView) profileSavedView.style.display = "block";
      if (profileFormView) profileFormView.style.display = "none";
      if (displaySavedAddress) displaySavedAddress.textContent = savedAddr || "غير محدد";
      if (displaySavedPhone) displaySavedPhone.textContent = savedPh || "غير مسجل";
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
    if (confirm("هل تريد مسح بيانات العنوان والهاتف المسجلة من هذا الجهاز؟")) {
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

  navShareBtn?.addEventListener("click", async () => {
    const officialUrl = "https://azwetna.web.app/";
    const shareText = "دليل «عَزْوَتْنَا» لخدمات وأهالي التجمع الخامس والتجمع الثالث والقطامية — تواصل مع أفضل مقدمي الخدمات الموثوقين مباشرة بدون وسيط:";
    if (navigator.share) {
      try {
        await navigator.share({ title: "منصة عَزْوَتْنَا | دليل خدمات التجمعات والقطامية", text: shareText, url: officialUrl });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const ok = await copyToClipboard(`${shareText}\n${officialUrl}`);
    showToast(ok ? "✅ تم نسخ رابط التطبيق لمشاركته مع جيرانك!" : officialUrl, 3000);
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
        alert(`⚠️ رقم الواتساب غير صحيح! مكتوب (${cleanPh.length}) أرقام — لازم يكون 11 رقم ويبدأ بـ 01.`);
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
    showToast("📍 تم حفظ منطقتك وترتيب الأقرب لبيتك الأول!", 2800);
  });

  logoutBtn?.addEventListener("click", async () => {
    if (!currentUser) return;
    try {
      await signOut(auth);
      showToast("تم تسجيل الخروج بنجاح.");
      window.closeAzModal("profileModalOverlay", false);
    } catch (_) {
      alert("حدث خطأ أثناء تسجيل الخروج.");
    }
  });
});

updateAddressPromptUI();
trackVisitOncePerSession();
initDirectoryData();

// إغلاق النوافذ بالضغط على الخلفية
['reportModal', 'allCategoriesModal', 'contactChooserModal', 'cardViewerModal', 'loginModal', 'sugModal', 'ratingModal', 'viewReviewsModal'].forEach((mId) => {
  const el = document.getElementById(mId);
  if (el) {
    el.addEventListener('click', (e) => {
      if (e.target === el) window.closeAzModal(mId, false);
    });
  }
});
