/**
 * 永慶聯賣案件管理系統 - iOS / Mobile Native Web Engine
 * 專為 iPhone 視網膜螢幕與行動手勢操作打造
 */

// ─── 狀態管理 (零金鑰前端架構，無明文密碼) ──────────────────
const AUTH_FAIL_KEY = 'yc_ios_auth_fail_state';
const MAX_AUTH_ATTEMPTS = 5;
const AUTH_LOCKOUT_MS = 15000;

let salesData = [];
let chengjiaoData = [];
let offshelfData = [];
let allData = [];
let filteredData = [];

function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function sanitizeUnitPrice(unitPrice, totalPrice, areaPing) {
    if (!totalPrice || !areaPing || areaPing <= 0 || totalPrice <= 0) {
        return (unitPrice && !isNaN(unitPrice) && unitPrice > 0) ? Math.round(unitPrice * 100) / 100 : null;
    }
    const calcUnitPrice = totalPrice / areaPing;
    if (!unitPrice || isNaN(unitPrice) || unitPrice <= 0) {
        return Math.round(calcUnitPrice * 100) / 100;
    }
    const unitInYuan = unitPrice / 10000;
    const ratioToCalc = unitInYuan / calcUnitPrice;
    if (ratioToCalc >= 0.5 && ratioToCalc <= 2.0) {
        return Math.round(unitInYuan * 100) / 100;
    }
    const ratioDirect = unitPrice / calcUnitPrice;
    if (ratioDirect > 5 || ratioDirect < 0.2) {
        return Math.round(calcUnitPrice * 100) / 100;
    }
    return Math.round(unitPrice * 100) / 100;
}

function getAuthLockState() {
    try {
        const raw = sessionStorage.getItem(AUTH_FAIL_KEY);
        return raw ? JSON.parse(raw) : { count: 0, lockUntil: 0 };
    } catch (e) {
        return { count: 0, lockUntil: 0 };
    }
}

function setAuthLockState(state) {
    try { sessionStorage.setItem(AUTH_FAIL_KEY, JSON.stringify(state)); } catch (e) {}
}

function safeGetItem(key, defVal = '') {
    try { return localStorage.getItem(key) || defVal; } catch(e) { return defVal; }
}
function safeSetItem(key, val) {
    try { localStorage.setItem(key, val); } catch(e) {}
}

let favorites = [];
try { favorites = JSON.parse(safeGetItem('yc_ios_favs', '[]')); } catch(e) { favorites = []; }

let currentSegment = 'all'; // 'all' | 'sales' | 'chengjiao' | 'offshelf'
let currentView = 'list';     // 'list' | 'fav' | 'stats'
let currentTown = '';
let currentCategory = '';
let currentYear = '';
let currentSearch = '';
let minPrice = null;
let maxPrice = null;
let minArea = null;
let maxArea = null;
let currentSort = 'date-desc';

let currentPage = 1;
const PAGE_SIZE = 25;
let currentDetailItem = null;
let searchDebounceTimer = null;

// ─── 初始化 ────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    initAuth();
    updateFavBadge();
});

function handleUserLogout() {
    safeSetItem('yc_ios_pin', '');
    safeSetItem('real_estate_app_auth_pin', '');
    safeSetItem('yc_ios_authed', 'false');
    safeSetItem('yc_user_name', '');
    const overlay = document.getElementById('passwordOverlay');
    if (overlay) overlay.style.display = 'flex';
    updateUserUI('未登入');
    showToast('已安全登出');
}

function updateUserUI(name) {
    const label = document.getElementById('userNameLabel');
    if (label) label.textContent = name;
}

function handleUserMenu() {
    const name = safeGetItem('yc_user_name') || '管理員';
    if (confirm(`👤 目前登入身分：${name}\n\n是否確定要登出並重新鎖定系統？`)) {
        handleUserLogout();
    }
}

// ─── 密碼與權限存取驗證 ────────────────────────────────────
function getStoredPin() {
    return safeGetItem('yc_ios_pin', '') || safeGetItem('real_estate_app_auth_pin', '');
}

function initAuth() {
    const storedPin = getStoredPin();
    const overlay = document.getElementById('passwordOverlay');
    const userName = safeGetItem('yc_user_name') || '已授權';
    updateUserUI(userName);

    if (storedPin) {
        if (overlay) overlay.style.display = 'none';
        loadDatasets(storedPin).then(ok => {
            if (!ok) {
                if (overlay) overlay.style.display = 'flex';
                const pwInput = document.getElementById('accessPassword');
                if (pwInput) setTimeout(() => pwInput.focus(), 100);
            }
        });
    } else {
        if (overlay) overlay.style.display = 'flex';
        const pwInput = document.getElementById('accessPassword');
        if (pwInput) setTimeout(() => pwInput.focus(), 100);
    }
}

async function checkAuth() {
    const input = document.getElementById('accessPassword');
    const val = input ? input.value.trim() : '';
    const errorMsg = document.getElementById('authErrorMsg');

    const lockState = getAuthLockState();
    const now = Date.now();
    if (lockState.lockUntil && now < lockState.lockUntil) {
        const remainSec = Math.ceil((lockState.lockUntil - now) / 1000);
        if (errorMsg) errorMsg.textContent = `🛡️ 錯誤次數過多，請於 ${remainSec} 秒後再試`;
        return;
    }

    if (!val) {
        if (errorMsg) errorMsg.textContent = '請輸入通行密碼';
        return;
    }

    if (errorMsg) errorMsg.textContent = '🔓 正在驗證與解密資料庫...';
    const success = await loadDatasets(val);
    if (success) {
        setAuthLockState({ count: 0, lockUntil: 0 });
        safeSetItem('yc_ios_pin', val);
        safeSetItem('real_estate_app_auth_pin', val);
        safeSetItem('yc_ios_authed', 'true');
        safeSetItem('yc_user_name', '系統管理員');
        updateUserUI('系統管理員');
        const overlay = document.getElementById('passwordOverlay');
        if (overlay) overlay.style.display = 'none';
        if (errorMsg) errorMsg.textContent = '';
        showToast('🔓 歡迎使用 iPhone 專用版');
    } else {
        const nextCount = (lockState.count || 0) + 1;
        const locked = nextCount >= MAX_AUTH_ATTEMPTS;
        setAuthLockState({
            count: locked ? 0 : nextCount,
            lockUntil: locked ? (Date.now() + AUTH_LOCKOUT_MS) : 0
        });
        if (errorMsg) {
            errorMsg.textContent = locked
                ? '🛡️ 連續錯誤 5 次，已暫時鎖定 15 秒'
                : `❌ 密碼錯誤，請重新輸入 (${nextCount}/${MAX_AUTH_ATTEMPTS})`;
        }
        if (input) {
            input.value = '';
            input.focus();
        }
    }
}

document.getElementById('accessPassword').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') checkAuth();
});

// ─── 載入資料庫 (軍規級 Web Crypto API AES-256-GCM + PBKDF2 動態解密) ────────
async function decryptPayload(encObj, enteredPin) {
    if (!encObj || !enteredPin) return [];
    if (Array.isArray(encObj)) return encObj;
    if (!encObj._encrypted || !encObj.data || !encObj.salt || !encObj.iv || !encObj.tag) return [];

    try {
        const strToBytes = b64 => {
            const bin = atob(b64);
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            return arr;
        };

        const salt = strToBytes(encObj.salt);
        const iv = strToBytes(encObj.iv);
        const tag = strToBytes(encObj.tag);
        const ciphertext = strToBytes(encObj.data);

        const cipherWithTag = new Uint8Array(ciphertext.length + tag.length);
        cipherWithTag.set(ciphertext);
        cipherWithTag.set(tag, ciphertext.length);

        const subtle = window.crypto.subtle;
        const enc = new TextEncoder();
        const baseKey = await subtle.importKey(
            'raw',
            enc.encode(enteredPin),
            { name: 'PBKDF2' },
            false,
            ['deriveKey']
        );

        const derivedKey = await subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: salt,
                iterations: 100000,
                hash: 'SHA-256'
            },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt']
        );

        const decryptedBuffer = await subtle.decrypt(
            { name: 'AES-GCM', iv: iv },
            derivedKey,
            cipherWithTag
        );

        const jsonStr = new TextDecoder('utf-8').decode(decryptedBuffer);
        return JSON.parse(jsonStr);
    } catch(err) {
        console.warn('Decryption failed with provided pin:', err);
        return null;
    }
}

async function fetchJsonWithRetry(url, maxRetries = 2) {
    for (let i = 0; i <= maxRetries; i++) {
        try {
            const reqUrl = i === 0 ? (url + (url.includes('?') ? '&' : '?') + 't=' + Date.now()) : url;
            const res = await fetch(reqUrl);
            if (res.ok) {
                const data = await res.json();
                if (data) return data;
            }
        } catch(err) {
            console.warn(`Fetch ${url} attempt ${i + 1} failed:`, err);
        }
        if (i < maxRetries) await new Promise(r => setTimeout(r, 400));
    }
    return null;
}

function updateSyncTimeDisplay(isoString) {
    const targetDate = isoString ? new Date(isoString) : new Date();
    const dObj = isNaN(targetDate.getTime()) ? new Date() : targetDate;
    const y = dObj.getFullYear();
    const m = String(dObj.getMonth() + 1).padStart(2, '0');
    const d = String(dObj.getDate()).padStart(2, '0');
    const hh = String(dObj.getHours()).padStart(2, '0');
    const mm = String(dObj.getMinutes()).padStart(2, '0');
    const timeStr = `${y}/${m}/${d} ${hh}:${mm}`;
    const el = document.getElementById('syncTimeText');
    if (el) el.textContent = timeStr;
}

const LAND_CATEGORIES = new Set(['農地', '建地', '農建地', '工業地', '土地']);

function getEffectivePing(item) {
    if (!item) return null;
    const b = (item.build_ping && item.build_ping > 0) ? item.build_ping : null;
    const l = (item.land_ping && item.land_ping > 0) ? item.land_ping : null;
    const a = (item.area_ping && item.area_ping > 0) ? item.area_ping : null;
    if (LAND_CATEGORIES.has(item.category)) {
        return l || a || b || null;
    }
    if (b && l) {
        if ((b < 15 && l >= b * 5) || (/建地|農地|買地送|基地/.test(item.name || '') && l >= b * 3)) {
            return l;
        }
    }
    return b || a || l || null;
}

function normalizeDataset(list, statusLabel) {
    list.forEach(item => {
        item.status = statusLabel;
        const effPing = getEffectivePing(item);
        item.unit_price = sanitizeUnitPrice(item.unit_price, item.total_price, effPing);
    });
}

async function loadDatasets(pin) {
    const effPin = pin || getStoredPin();
    if (!effPin) return false;

    try {
        const [rawSales, rawChengjiao, rawOffshelf] = await Promise.all([
            fetchJsonWithRetry('sales_data.json'),
            fetchJsonWithRetry('chengjiao_data.json'),
            fetchJsonWithRetry('offshelf_data.json')
        ]);

        const [sRes, cRes, oRes] = await Promise.all([
            decryptPayload(rawSales, effPin),
            decryptPayload(rawChengjiao, effPin),
            decryptPayload(rawOffshelf, effPin)
        ]);

        if (sRes === null && cRes === null && oRes === null) {
            return false; // Decryption failed due to wrong password
        }

        salesData = sRes || [];
        chengjiaoData = cRes || [];
        offshelfData = oRes || [];

        normalizeDataset(salesData, '銷售中');
        normalizeDataset(chengjiaoData, '已售出');
        normalizeDataset(offshelfData, '已下架');

        allData = [...salesData, ...chengjiaoData, ...offshelfData];

        const rawUpdatedAt = (rawSales && rawSales._updated_at) || (rawChengjiao && rawChengjiao._updated_at) || (rawOffshelf && rawOffshelf._updated_at);
        updateSyncTimeDisplay(rawUpdatedAt);

        const countAll = document.getElementById('allSegCount');
        const countSales = document.getElementById('salesSegCount');
        const countSold = document.getElementById('soldSegCount');
        const countOffshelf = document.getElementById('offshelfSegCount');
        if (countAll) countAll.textContent = allData.length.toLocaleString();
        if (countSales) countSales.textContent = salesData.length.toLocaleString();
        if (countSold) countSold.textContent = chengjiaoData.length.toLocaleString();
        if (countOffshelf) countOffshelf.textContent = offshelfData.length.toLocaleString();

        applyFilterAndRender();
        renderStats();
        return true;
    } catch(e) {
        console.error('Failed to load datasets:', e);
        showToast('連線中，請點擊右上角重試');
        return false;
    }
}

function refreshData() {
    const icon = document.getElementById('refreshIcon');
    icon.classList.add('fa-spin');
    loadDatasets().then((ok) => {
        setTimeout(() => icon.classList.remove('fa-spin'), 600);
        if (ok) showToast('✅ 資料庫已同步至最新');
        else showToast('⚠️ 同步失敗，請檢查密碼');
    });
}

// ─── 切換分段 (全部 / 銷售中 / 已成交 / 已下架) ───────────────────────────
function switchSegment(seg) {
    currentSegment = seg || 'all';
    const tabAll = document.getElementById('tabAllBtn');
    if (tabAll) tabAll.classList.toggle('active', currentSegment === 'all');
    document.getElementById('tabSalesBtn').classList.toggle('active', currentSegment === 'sales');
    document.getElementById('tabSoldBtn').classList.toggle('active', currentSegment === 'chengjiao');
    const offBtn = document.getElementById('tabOffshelfBtn');
    if (offBtn) offBtn.classList.toggle('active', currentSegment === 'offshelf');
    currentPage = 1;
    applyFilterAndRender();
}

// ─── 搜尋與快速標籤篩選 ───────────────────────────────────
function handleSearchInput() {
    currentSearch = document.getElementById('searchInput').value.trim();
    document.getElementById('clearSearchBtn').style.display = currentSearch ? 'block' : 'none';
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
        currentPage = 1;
        applyFilterAndRender();
    }, 150);
}

function clearSearch() {
    document.getElementById('searchInput').value = '';
    document.getElementById('clearSearchBtn').style.display = 'none';
    currentSearch = '';
    currentPage = 1;
    applyFilterAndRender();
}

function selectTownPill(btn, town) {
    document.querySelectorAll('#townPills .pill-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentTown = town;
    currentPage = 1;
    applyFilterAndRender();
}

function selectCategoryPill(btn, cat) {
    document.querySelectorAll('#categoryPills .pill-btn-sm').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentCategory = cat;
    currentPage = 1;
    applyFilterAndRender();
}

// ─── 核心篩選與排序引擎 ────────────────────────────────────
function applyFilterAndRender() {
    let rawData = allData;
    if (currentSegment === 'sales') rawData = salesData;
    else if (currentSegment === 'chengjiao') rawData = chengjiaoData;
    else if (currentSegment === 'offshelf') rawData = offshelfData;
    const q = currentSearch.toLowerCase();

    filteredData = rawData.filter(item => {
        // 1. 關鍵字搜尋 (案名, 地段, 門牌, 經紀人, 物件編號, 店名)
        if (q) {
            const matchName = (item.name || '').toLowerCase().includes(q);
            const matchLoc = (item.location || '').toLowerCase().includes(q);
            const matchAgent = (item.agent || '').toLowerCase().includes(q);
            const matchCode = (item.code || '').toLowerCase().includes(q);
            const matchStore = (item.store_name || '').toLowerCase().includes(q);
            if (!matchName && !matchLoc && !matchAgent && !matchCode && !matchStore) return false;
        }

        // 2. 鄉鎮篩選 (同時相容完整鄉鎮名與簡稱，如 羅東鎮 / 羅東)
        if (currentTown) {
            const loc = item.location || '';
            const nm = item.name || '';
            const shortTown = currentTown.replace(/[鄉鎮市]$/, '');
            if (!loc.includes(currentTown) && !nm.includes(currentTown) && !loc.includes(shortTown) && !nm.includes(shortTown)) {
                return false;
            }
        }

        // 3. 類別篩選
        if (currentCategory && item.category !== currentCategory) {
            return false;
        }

        // 3.5 年度篩選 (民國年)
        if (currentYear) {
            const rocYear = parseInt(String(item.date || '').split('/')[0], 10);
            if (currentYear === 'recent2') {
                if (isNaN(rocYear) || rocYear < 114) return false;
            } else if (currentYear === 'older') {
                if (isNaN(rocYear) || rocYear >= 114) return false;
            } else {
                if (String(rocYear) !== currentYear) return false;
            }
        }

        // 4. 總價區間
        const price = item.total_price;
        if (minPrice !== null && (price === null || price < minPrice)) return false;
        if (maxPrice !== null && (price === null || price > maxPrice)) return false;

        // 5. 坪數區間
        const ping = item.area_ping || item.build_ping || item.land_ping;
        if (minArea !== null && (ping === null || ping < minArea)) return false;
        if (maxArea !== null && (ping === null || ping > maxArea)) return false;

        return true;
    });

    // 排序
    sortData(filteredData, currentSort);

    // 更新計數
    document.getElementById('resultCount').textContent = filteredData.length.toLocaleString();

    // 渲染卡片
    renderCardList();
}

function sortData(list, sortType) {
    list.sort((a, b) => {
        if (sortType === 'date-desc') {
            const dA = a.date || '0000/00/00';
            const dB = b.date || '0000/00/00';
            return dB.localeCompare(dA);
        }
        if (sortType === 'price-asc') {
            const vA = (a.total_price && a.total_price > 0) ? a.total_price : Infinity;
            const vB = (b.total_price && b.total_price > 0) ? b.total_price : Infinity;
            return vA - vB;
        }
        if (sortType === 'price-desc') {
            const vA = (a.total_price && a.total_price > 0) ? a.total_price : -Infinity;
            const vB = (b.total_price && b.total_price > 0) ? b.total_price : -Infinity;
            return vB - vA;
        }
        if (sortType === 'unit-asc') {
            const vA = (a.unit_price && a.unit_price > 0) ? a.unit_price : Infinity;
            const vB = (b.unit_price && b.unit_price > 0) ? b.unit_price : Infinity;
            return vA - vB;
        }
        if (sortType === 'unit-desc') {
            const vA = (a.unit_price && a.unit_price > 0) ? a.unit_price : -Infinity;
            const vB = (b.unit_price && b.unit_price > 0) ? b.unit_price : -Infinity;
            return vB - vA;
        }
        if (sortType === 'area-desc') {
            const pA = a.area_ping || a.build_ping || a.land_ping || 0;
            const pB = b.area_ping || b.build_ping || b.land_ping || 0;
            const vA = (pA > 0) ? pA : -Infinity;
            const vB = (pB > 0) ? pB : -Infinity;
            return vB - vA;
        }
        if (sortType === 'area-asc') {
            const pA = a.area_ping || a.build_ping || a.land_ping || 0;
            const pB = b.area_ping || b.build_ping || b.land_ping || 0;
            const vA = (pA > 0) ? pA : Infinity;
            const vB = (pB > 0) ? pB : Infinity;
            return vA - vB;
        }
        return 0;
    });
}

// ─── 渲染卡片列表 (Fluid Cards) ───────────────────────────
function renderCardList() {
    const container = document.getElementById('cardListContainer');
    const paginationBar = document.getElementById('paginationBar');

    if (filteredData.length === 0) {
        container.innerHTML = `
            <div class="ios-empty-state">
                <i class="fa-solid fa-folder-open"></i>
                <p>找不到符合條件的案件</p>
                <span>請嘗試更換鄉鎮標籤或調整篩選條件</span>
            </div>
        `;
        paginationBar.style.display = 'none';
        return;
    }

    const totalPages = Math.ceil(filteredData.length / PAGE_SIZE);
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const endIdx = Math.min(startIdx + PAGE_SIZE, filteredData.length);
    const pageItems = filteredData.slice(startIdx, endIdx);

    let html = '';
    pageItems.forEach((item, relIdx) => {
        const absIdx = startIdx + relIdx;
        const isFav = favorites.some(f => f.code === item.code && f.name === item.name);
        const catSafe = escapeHtml(item.category || '其他');
        const catClass = `cat-${catSafe}`;
        const effPingVal = item.area_ping || item.build_ping || item.land_ping;
        const effPing = (effPingVal && !isNaN(effPingVal)) ? (Math.round(parseFloat(effPingVal) * 100) / 100) : '--';
        const buildPing = (item.build_ping && !isNaN(item.build_ping)) ? (Math.round(parseFloat(item.build_ping) * 100) / 100) : 0;
        const landPing = (item.land_ping && !isNaN(item.land_ping)) ? (Math.round(parseFloat(item.land_ping) * 100) / 100) : 0;
        const unitPrice = item.unit_price ? `${item.unit_price}萬/坪` : '--';
        const agentName = item.agent || '永慶聯賣';
        const firstChar = escapeHtml(agentName.charAt(0));

        const dateBadge = item.date ? `<span class="card-date-badge"><i class="fa-regular fa-calendar-days"></i> ${escapeHtml(item.date)}</span>` : '';
        let statusBadge = '';
        if (item.status === '已售出' || item.status === '成交') {
            statusBadge = `<span class="card-status-badge card-status-sold"><i class="fa-solid fa-handshake"></i> 已售出</span>`;
        } else if (item.status === '已下架') {
            statusBadge = `<span class="card-status-badge card-status-off"><i class="fa-solid fa-ban"></i> 已下架</span>`;
        } else {
            statusBadge = `<span class="card-status-badge card-status-sales"><i class="fa-solid fa-house-circle-check"></i> 銷售中</span>`;
        }

        html += `
            <div class="ios-property-card" onclick="openDetailByIndex(${absIdx})">
                <div class="card-top-row">
                    <div class="card-tags-left">
                        <span class="card-category-tag ${catClass}">${catSafe}</span>
                        ${statusBadge}
                        ${dateBadge}
                    </div>
                    <button class="card-fav-btn ${isFav ? 'active' : ''}" onclick="toggleFavByIndex(event, ${absIdx})">
                        <i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i>
                    </button>
                </div>
                <h3 class="card-title">${escapeHtml(item.name || '')}</h3>

                <div class="card-location-row">
                    <i class="fa-solid fa-location-dot"></i>
                    <span>${escapeHtml(item.location || '宜蘭地區')}</span>
                </div>

                <div class="card-metrics-grid">
                    <div class="metric-item">
                        <span class="metric-label">總坪數</span>
                        <span class="metric-val">${effPing}${effPing !== '--' ? '坪' : ''}</span>
                    </div>
                    <div class="metric-item">
                        <span class="metric-label">建坪 / 地坪</span>
                        <span class="metric-val">${buildPing} / ${landPing}</span>
                    </div>
                    <div class="metric-item">
                        <span class="metric-label">單價</span>
                        <span class="metric-val">${unitPrice}</span>
                    </div>
                </div>

                <div class="card-bottom-row">
                    <div class="card-agent-badge">
                        <span class="agent-avatar">${firstChar}</span>
                        <span>${escapeHtml(agentName)}</span>
                    </div>
                    <div class="card-price-badge">
                        <span class="price-num">${item.total_price ? item.total_price.toLocaleString() : '--'}</span>
                        <span class="price-unit">萬</span>
                    </div>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;

    // 分頁條
    if (totalPages > 1) {
        paginationBar.style.display = 'flex';
        document.getElementById('pageIndicator').textContent = `${currentPage} / ${totalPages}`;
        document.getElementById('btnPrevPage').disabled = currentPage === 1;
        document.getElementById('btnNextPage').disabled = currentPage === totalPages;
    } else {
        paginationBar.style.display = 'none';
    }
}

function prevPage() {
    if (currentPage > 1) {
        currentPage--;
        renderCardList();
        document.getElementById('mainScroll').scrollTo({ top: 0, behavior: 'smooth' });
    }
}

function nextPage() {
    const totalPages = Math.ceil(filteredData.length / PAGE_SIZE);
    if (currentPage < totalPages) {
        currentPage++;
        renderCardList();
        document.getElementById('mainScroll').scrollTo({ top: 0, behavior: 'smooth' });
    }
}

// ─── 案件詳情底部抽屜 (Bottom Sheet) ─────────────────────
function openDetailByIndex(idx) {
    const item = filteredData[idx];
    if (item) openDetailSheet(item);
}

function openFavDetailByIndex(idx) {
    const item = favorites[idx];
    if (item) openDetailSheet(item);
}

function openDetailSheet(itemOrEncoded) {
    const item = typeof itemOrEncoded === 'string'
        ? JSON.parse(decodeURIComponent(itemOrEncoded))
        : itemOrEncoded;
    if (!item) return;
    currentDetailItem = item;

    document.getElementById('sheetCategory').textContent = item.category || '其他';
    document.getElementById('sheetCategory').className = `sheet-category-badge cat-${item.category || '其他'}`;
    document.getElementById('sheetTitle').textContent = item.name || '';
    document.getElementById('sheetPrice').textContent = item.total_price ? item.total_price.toLocaleString() : '--';
    document.getElementById('sheetUnitPrice').textContent = item.unit_price ? `單價：約 ${item.unit_price} 萬/坪` : '單價：--';
    
    document.getElementById('sheetArea').textContent = item.area_ping ? `${item.area_ping} 坪` : '--';
    document.getElementById('sheetBuild').textContent = item.build_ping ? `${item.build_ping} 坪` : '--';
    document.getElementById('sheetLand').textContent = item.land_ping ? `${item.land_ping} 坪` : '--';
    document.getElementById('sheetCode').textContent = item.code || '--';

    document.getElementById('sheetLocation').textContent = item.location || '宜蘭地區';
    document.getElementById('sheetAgent').textContent = item.agent || '永慶聯賣';
    document.getElementById('sheetStore').textContent = item.store_name || '永慶不動產加盟體系';
    document.getElementById('sheetDate').textContent = item.date || '--';

    // 歷次委託與改價軌跡渲染 (全面 XSS 跳脫)
    const histSection = document.getElementById('sheetHistorySection');
    const histTimeline = document.getElementById('sheetHistoryTimeline');
    if (histSection && histTimeline) {
        if (item.history && Array.isArray(item.history) && item.history.length > 0) {
            histSection.style.display = 'block';
            let histHtml = '';
            // Newest on top
            const revHist = item.history.slice().reverse();
            revHist.forEach((h, idx) => {
                const isCurrent = idx === 0;
                histHtml += `
                    <div class="history-timeline-item ${isCurrent ? 'current' : ''}">
                        <div class="history-timeline-dot"></div>
                        <div class="history-timeline-header">
                            <span class="history-timeline-date"><i class="fa-regular fa-calendar"></i> ${escapeHtml(h.date || '--')}</span>
                            <span class="history-timeline-price">${h.total_price ? Number(h.total_price).toLocaleString() + ' 萬' : ''}</span>
                        </div>
                        ${h.name ? `<div class="history-timeline-name"><i class="fa-solid fa-tag"></i> 案名：${escapeHtml(h.name)}</div>` : ''}
                        <div class="history-timeline-event">${escapeHtml(h.event || '資料異動更正')}</div>
                        ${h.agent ? `<div class="history-timeline-meta"><i class="fa-solid fa-user-tie"></i> ${escapeHtml(h.agent)} ${h.store_name ? '· ' + escapeHtml(h.store_name) : ''}</div>` : ''}
                    </div>
                `;
            });
            histTimeline.innerHTML = histHtml;
        } else {
            histSection.style.display = 'none';
        }
    }

    // 收藏按鈕狀態
    const isFav = favorites.some(f => f.code === item.code && f.name === item.name);
    const favBtn = document.getElementById('btnSheetFav');
    favBtn.className = `action-btn btn-fav ${isFav ? 'active' : ''}`;
    favBtn.innerHTML = `<i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i> <span>${isFav ? '已收藏' : '加入收藏'}</span>`;

    document.getElementById('detailBackdrop').classList.add('active');
    document.getElementById('detailSheet').classList.add('active');
}

function closeDetailSheet() {
    document.getElementById('detailBackdrop').classList.remove('active');
    document.getElementById('detailSheet').classList.remove('active');
}

// ─── 業務 1 鍵功能：複製 LINE 格式 ───────────────────────
function copyLineFormat() {
    if (!currentDetailItem) return;
    const r = currentDetailItem;
    const effPing = r.area_ping || r.build_ping || r.land_ping || '--';

    const text = `🏡【永慶聯賣嚴選案件】
🏷️ 案名：${r.name}
💰 開價：${r.total_price ? r.total_price + ' 萬' : '面議'}${r.unit_price ? '（單價約 ' + r.unit_price + ' 萬/坪）' : ''}
🏠 類型：${r.category || '不動產'}
📐 坪數：權狀約 ${effPing} 坪${r.build_ping ? ' (建坪 ' + r.build_ping + '坪)' : ''}${r.land_ping ? ' (地坪 ' + r.land_ping + '坪)' : ''}
📍 坐落：${r.location || '宜蘭地區'}
👤 接案同仁：${r.agent || '永慶聯賣'}
🏪 所屬店別：${r.store_name || '永慶不動產加盟體系'}
🔢 物件編號：${r.code || '--'}

歡迎預約帶看或同行調件聯賣配對！`;

    navigator.clipboard.writeText(text).then(() => {
        showToast('📋 已複製 LINE 客戶傳送格式！');
    }).catch(() => {
        showToast('複製失敗，請手動複製');
    });
}

// ─── 業務 1 鍵功能：地圖導航 ─────────────────────────────
function openMapNavigation() {
    if (!currentDetailItem || !currentDetailItem.location) {
        showToast('無明確坐落地址可供導航');
        return;
    }
    const loc = encodeURIComponent(currentDetailItem.location);
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    if (isIOS) {
        window.open(`maps://?q=${loc}`, '_blank');
    } else {
        window.open(`https://www.google.com/maps/search/?api=1&query=${loc}`, '_blank');
    }
}

// ─── 業務 1 鍵功能：iPhone 原生分享 ──────────────────────
function shareListing() {
    if (!currentDetailItem) return;
    const r = currentDetailItem;
    if (navigator.share) {
        navigator.share({
            title: r.name,
            text: `${r.name} - 開價 ${r.total_price}萬 / ${r.location}`,
            url: window.location.href
        }).catch(() => {});
    } else {
        copyLineFormat();
    }
}

// ─── 收藏功能管理 ────────────────────────────────────────
function toggleFavByIndex(e, absIdx) {
    e.stopPropagation();
    const item = filteredData[absIdx];
    if (item) toggleFavItem(item);
}

function removeFavByIndex(e, favIdx) {
    e.stopPropagation();
    const item = favorites[favIdx];
    if (item) toggleFavItem(item);
}

function toggleFavItem(item) {
    const idx = favorites.findIndex(f => f.code === item.code && f.name === item.name);
    if (idx >= 0) {
        favorites.splice(idx, 1);
        showToast('已取消收藏');
    } else {
        favorites.push(item);
        showToast('⭐ 已加入我的收藏');
    }
    safeSetItem('yc_ios_favs', JSON.stringify(favorites));
    updateFavBadge();
    renderCardList();
    if (currentView === 'fav') renderFavList();
}

function toggleFav(e, encodedItem) {
    e.stopPropagation();
    const item = JSON.parse(decodeURIComponent(encodedItem));
    toggleFavItem(item);
}

function toggleSheetFav() {
    if (!currentDetailItem) return;
    const item = currentDetailItem;
    const idx = favorites.findIndex(f => f.code === item.code && f.name === item.name);
    const favBtn = document.getElementById('btnSheetFav');
    if (idx >= 0) {
        favorites.splice(idx, 1);
        favBtn.className = 'action-btn btn-fav';
        favBtn.innerHTML = '<i class="fa-regular fa-star"></i> <span>加入收藏</span>';
        showToast('已取消收藏');
    } else {
        favorites.push(item);
        favBtn.className = 'action-btn btn-fav active';
        favBtn.innerHTML = '<i class="fa-solid fa-star"></i> <span>已收藏</span>';
        showToast('⭐ 已加入我的收藏');
    }
    localStorage.setItem('yc_ios_favs', JSON.stringify(favorites));
    updateFavBadge();
    renderCardList();
    if (currentView === 'fav') renderFavList();
}

function updateFavBadge() {
    document.getElementById('favBadge').textContent = favorites.length;
    document.getElementById('favTotalCount').textContent = `${favorites.length} 筆`;
}

function renderFavList() {
    const container = document.getElementById('favCardList');
    if (favorites.length === 0) {
        container.innerHTML = `
            <div class="ios-empty-state">
                <i class="fa-regular fa-star"></i>
                <p>尚未收藏任何案件</p>
                <span>在案件卡片點擊 ⭐ 即可加入收藏便於客戶帶看</span>
            </div>
        `;
        return;
    }

    let html = '';
    favorites.forEach((item, favIdx) => {
        const catSafe = escapeHtml(item.category || '其他');
        const catClass = `cat-${catSafe}`;
        const effPing = item.area_ping || item.build_ping || item.land_ping || '--';
        const unitPrice = item.unit_price ? `${item.unit_price}萬/坪` : '--';
        const agentName = item.agent || '永慶聯賣';
        const firstChar = escapeHtml(agentName.charAt(0));
        const storeShort = item.store_name ? (item.store_name.length > 8 ? item.store_name.slice(0, 8) + '...' : item.store_name) : '永慶聯賣';

        const dateBadge = item.date ? `<span class="card-date-badge"><i class="fa-regular fa-calendar-days"></i> ${escapeHtml(item.date)}</span>` : '';

        html += `
            <div class="ios-property-card" onclick="openFavDetailByIndex(${favIdx})">
                <div class="card-top-row">
                    <div class="card-tags-left">
                        <span class="card-category-tag ${catClass}">${catSafe}</span>
                        ${dateBadge}
                    </div>
                    <button class="card-fav-btn active" onclick="removeFavByIndex(event, ${favIdx})">
                        <i class="fa-solid fa-star"></i>
                    </button>
                </div>
                <h3 class="card-title">${escapeHtml(item.name || '')}</h3>
                <div class="card-location-row">
                    <i class="fa-solid fa-location-dot"></i>
                    <span>${escapeHtml(item.location || '宜蘭地區')}</span>
                </div>
                <div class="card-metrics-grid">
                    <div class="metric-item">
                        <span class="metric-label">總坪數</span>
                        <span class="metric-val">${effPing}${effPing !== '--' ? '坪' : ''}</span>
                    </div>
                    <div class="metric-item">
                        <span class="metric-label">單價</span>
                        <span class="metric-val">${unitPrice}</span>
                    </div>
                    <div class="metric-item">
                        <span class="metric-label">業務同仁</span>
                        <span class="metric-val">${escapeHtml(agentName)}</span>
                    </div>
                </div>
                <div class="card-bottom-row">
                    <div class="card-agent-badge">
                        <span class="agent-avatar">${firstChar}</span>
                        <span>${escapeHtml(storeShort)}</span>
                    </div>
                    <div class="card-price-badge">
                        <span class="price-num">${item.total_price ? item.total_price.toLocaleString() : '--'}</span>
                        <span class="price-unit">萬</span>
                    </div>
                </div>
            </div>
        `;
    });
    container.innerHTML = html;
}

// ─── 底部標籤導覽視圖切換 ─────────────────────────────────
function switchView(view) {
    currentView = view;
    document.getElementById('navTabList').classList.toggle('active', view === 'list');
    document.getElementById('navTabFav').classList.toggle('active', view === 'fav');
    document.getElementById('navTabStats').classList.toggle('active', view === 'stats');

    document.getElementById('mainScroll').style.display = view === 'list' ? 'block' : 'none';
    document.getElementById('favoritesView').style.display = view === 'fav' ? 'block' : 'none';
    document.getElementById('statsView').style.display = view === 'stats' ? 'block' : 'none';

    if (view === 'fav') renderFavList();
    if (view === 'stats') renderStats();
}

// ─── 行情統計儀表 ─────────────────────────────────────────
function renderStats() {
    const list = salesData;
    if (list.length === 0) return;

    document.getElementById('kpiSalesTotal').textContent = `${salesData.length} 筆`;
    document.getElementById('kpiSoldTotal').textContent = `${chengjiaoData.length} 筆`;

    let sumUnit = 0, countUnit = 0, sumTotal = 0, countTotal = 0;
    const townCounts = {};
    const catCounts = {};

    const TOWN_PAIRS = [
        ['羅東鎮', '羅東'], ['冬山鄉', '冬山'], ['五結鄉', '五結'], ['三星鄉', '三星'],
        ['宜蘭市', '宜蘭'], ['蘇澳鎮', '蘇澳'], ['礁溪鄉', '礁溪'], ['員山鄉', '員山'],
        ['壯圍鄉', '壯圍'], ['頭城鎮', '頭城'], ['大同鄉', '大同'], ['南澳鄉', '南澳']
    ];

    list.forEach(r => {
        if (r.unit_price && r.unit_price > 0) {
            sumUnit += r.unit_price;
            countUnit++;
        }
        if (r.total_price && r.total_price > 0) {
            sumTotal += r.total_price;
            countTotal++;
        }
        const locAndName = (r.location || '') + ' ' + (r.name || '');
        let t = '其他地區';
        for (const [full, short] of TOWN_PAIRS) {
            if (locAndName.includes(full) || locAndName.includes(short)) {
                t = full;
                break;
            }
        }
        townCounts[t] = (townCounts[t] || 0) + 1;

        const c = r.category || '其他';
        catCounts[c] = (catCounts[c] || 0) + 1;
    });

    document.getElementById('kpiAvgUnitPrice').textContent = countUnit ? `${(sumUnit / countUnit).toFixed(1)} 萬` : '--';
    document.getElementById('kpiAvgTotalPrice').textContent = countTotal ? `${Math.round(sumTotal / countTotal).toLocaleString()} 萬` : '--';

    // 鄉鎮排名
    const townEntries = Object.entries(townCounts).sort((a, b) => b[1] - a[1]);
    let townHtml = '';
    townEntries.forEach(([t, count]) => {
        const pct = ((count / list.length) * 100).toFixed(1);
        townHtml += `
            <div class="stat-row-item">
                <span><b>${escapeHtml(t)}</b></span>
                <span>${count} 筆 (${pct}%)</span>
            </div>
        `;
    });
    document.getElementById('townStatsList').innerHTML = townHtml;

    // 類別排名
    const catEntries = Object.entries(catCounts).sort((a, b) => b[1] - a[1]);
    let catHtml = '';
    catEntries.forEach(([c, count]) => {
        const pct = ((count / list.length) * 100).toFixed(1);
        catHtml += `
            <div class="stat-row-item">
                <span><b>${escapeHtml(c)}</b></span>
                <span>${count} 筆 (${pct}%)</span>
            </div>
        `;
    });
    document.getElementById('catStatsList').innerHTML = catHtml;
}

// ─── 篩選與排序抽屜 ───────────────────────────────────────
function openFilterSheet() {
    document.getElementById('minPriceInput').value = minPrice || '';
    document.getElementById('maxPriceInput').value = maxPrice || '';
    document.getElementById('minAreaInput').value = minArea || '';
    document.getElementById('maxAreaInput').value = maxArea || '';
    document.querySelectorAll('.year-opt-btn').forEach(b => b.classList.toggle('active', b.dataset.year === currentYear));
    document.querySelectorAll('.sort-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.sort === currentSort));

    document.getElementById('filterBackdrop').classList.add('active');
    document.getElementById('filterSheet').classList.add('active');
}

function closeFilterSheet() {
    document.getElementById('filterBackdrop').classList.remove('active');
    document.getElementById('filterSheet').classList.remove('active');
}

function setYearOption(btn, yearVal) {
    document.querySelectorAll('.year-opt-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentYear = yearVal;
}

function setSortOption(btn, sortVal) {
    document.querySelectorAll('.sort-mode-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentSort = sortVal;
}

function resetFilters() {
    minPrice = null;
    maxPrice = null;
    minArea = null;
    maxArea = null;
    currentYear = '';
    currentSort = 'date-desc';
    document.getElementById('minPriceInput').value = '';
    document.getElementById('maxPriceInput').value = '';
    document.getElementById('minAreaInput').value = '';
    document.getElementById('maxAreaInput').value = '';
    document.querySelectorAll('.year-opt-btn').forEach(b => b.classList.toggle('active', b.dataset.year === ''));
    document.querySelectorAll('.sort-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.sort === 'date-desc'));
    const sortLabel = document.getElementById('currentSortLabel');
    if (sortLabel) sortLabel.textContent = '最新建立';
    closeFilterSheet();
    applyFilterAndRender();
    showToast('篩選條件已重設');
}

function applyAdvancedFilter() {
    minPrice = parseFloat(document.getElementById('minPriceInput').value) || null;
    maxPrice = parseFloat(document.getElementById('maxPriceInput').value) || null;
    minArea = parseFloat(document.getElementById('minAreaInput').value) || null;
    maxArea = parseFloat(document.getElementById('maxAreaInput').value) || null;
    closeFilterSheet();
    currentPage = 1;
    applyFilterAndRender();
    showToast('已套用進階篩選條件');
}

// ─── 排序選單 Sheet ───────────────────────────────────────
function openSortSheet() {
    document.getElementById('sortBackdrop').classList.add('active');
    document.getElementById('sortSheet').classList.add('active');
}

function closeSortSheet() {
    document.getElementById('sortBackdrop').classList.remove('active');
    document.getElementById('sortSheet').classList.remove('active');
}

function selectSort(sortVal, label) {
    currentSort = sortVal;
    document.getElementById('currentSortLabel').textContent = label;
    closeSortSheet();
    currentPage = 1;
    applyFilterAndRender();
    showToast(`已切換為：${label}`);
}

// ─── iOS Toast 提示 ────────────────────────────────────────
let toastTimeout = null;
function showToast(msg) {
    const toast = document.getElementById('iosToast');
    toast.textContent = msg;
    toast.classList.add('active');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
        toast.classList.remove('active');
    }, 2200);
}

// ─── 內部資料安全與防爬保護 (Anti-Scraping & Copy Protection) ───────
document.addEventListener('contextmenu', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    e.preventDefault();
});

document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'u')) {
        e.preventDefault();
    }
});
