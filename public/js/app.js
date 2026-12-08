// 3. STATE MANAGEMENT
const SIDEBAR_STATE_KEY = 'hoga_b_sidebar_collapsed_v1';

let appData = {};
let currentTab = 'overview';
let selectedLine = 'ALL';
let selectedFactory = 'ALL';
let pageSize = 25;
let currentPage = 1;
try { const ps = Number(localStorage.getItem('hoga_page_size')); if ([10, 25, 50, 100].includes(ps)) pageSize = ps; } catch (e) { /* abaikan */ }
let dateFrom = '';   // 'YYYY-MM-DD' atau kosong
let dateTo = '';
let searchQuery = '';
let sheetSyncEnabled = false;

// Ikon bersifat dekoratif; gangguan CDN tidak boleh menghentikan pemuatan data.
function refreshIcons() {
    try {
        if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
    } catch (error) { console.warn('Gagal memuat ikon:', error); }
}

// 4. INITIALIZATION
document.addEventListener('DOMContentLoaded', async () => {
    if (!(await loadCurrentUser())) return; // belum login -> dialihkan ke /login
    populateFactoryDropdown();
    populateLineDropdown();
    initSidebarState();
    Object.keys(SHEET_CONFIG).forEach(k => (appData[k] = []));
    renderSheetNav();
    renderAll();
    refreshIcons();
    await loadAppData(true);
    // Ambil perubahan yang masuk dari Google Sheet / pengguna lain tiap 60 detik
    setInterval(() => {
        if (document.hidden) return;
        if (!document.getElementById('row-modal').classList.contains('hidden')) return;
        loadAppData(true, true);
    }, 60000);
});

// ===== Sheet dinamis (Jalan B): menu & konfigurasi mengikuti tab di Google Spreadsheet =====
const NAV_COLOR_CLASS = {
    purple: 'text-purple-400', cyan: 'text-cyan-400', emerald: 'text-emerald-400', amber: 'text-amber-400', rose: 'text-rose-400',
    blue: 'text-blue-400', violet: 'text-violet-400', teal: 'text-teal-400', orange: 'text-orange-400',
    pink: 'text-pink-400', lime: 'text-lime-400', sky: 'text-sky-400', fuchsia: 'text-fuchsia-400'
};
let sheetSignature = '';

function applySheetConfigs(list) {
    const next = {};
    list.forEach((c, i) => { next[c.sheet_key] = buildSheetConfig(c, i); });
    const sig = JSON.stringify(list.map(c => [c.sheet_key, c.title, c.columns]));
    SHEET_CONFIG = next;
    if (sig === sheetSignature) return;
    sheetSignature = sig;
    renderSheetNav();
    if (currentTab !== 'overview' && !SHEET_CONFIG[currentTab]) {
        showToast('Sheet "' + currentTab + '" sudah tidak ada di spreadsheet. Kembali ke Overview.');
        switchTab('overview');
    }
}

function renderSheetNav() {
    const nav = document.getElementById('sheet-nav');
    if (!nav) return;
    const keys = Object.keys(SHEET_CONFIG);
    const cnt = document.getElementById('sheet-count');
    if (cnt) cnt.textContent = keys.length;
    nav.innerHTML = keys.map(key => {
        const c = SHEET_CONFIG[key];
        const label = c.navLabel || c.sheetName || c.title;
        return `
        <button onclick="switchTab('${escapeAttr(key)}')" data-tab="${escapeAttr(key)}"
                class="tab-btn relative w-full group flex items-center justify-between px-3 py-2.5 text-xs sm:text-[13px] font-medium rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition">
            <div class="flex items-center gap-3 min-w-0">
                <i data-lucide="${escapeAttr(c.icon)}" class="w-4 h-4 shrink-0 ${NAV_COLOR_CLASS[c.color] || 'text-slate-400'}"></i>
                <span class="sidebar-text truncate">${escapeHtml(label)}</span>
            </div>
            <span id="badge-${escapeAttr(key)}" class="sidebar-badge px-2 py-0.5 text-[10px] font-bold rounded-full bg-slate-800 text-slate-300 border border-slate-700">0</span>
            <span class="sidebar-tooltip fixed left-20 z-50 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-800 border border-slate-700 rounded-lg shadow-lg whitespace-nowrap pointer-events-none">
                ${escapeHtml(c.sheetName || c.title)}
            </span>
        </button>`;
    }).join('');
    refreshTabHighlight();
    refreshIcons();
}

function refreshTabHighlight() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        const isTarget = btn.getAttribute('data-tab') === currentTab;
        if (isTarget) {
            btn.classList.add('bg-blue-600', 'text-white', 'font-semibold', 'shadow-sm', 'shadow-blue-600/20');
            btn.classList.remove('text-slate-400', 'font-medium', 'hover:text-white', 'hover:bg-slate-800/80');
        } else {
            btn.classList.remove('bg-blue-600', 'text-white', 'font-semibold', 'shadow-sm', 'shadow-blue-600/20');
            btn.classList.add('text-slate-400', 'font-medium', 'hover:text-white', 'hover:bg-slate-800/80');
        }
    });
}

// Filter Factory & Line (daftar pabrik/line ada di FACTORIES di data.js)
function populateFactoryDropdown() {
    const sel = document.getElementById('factory-filter');
    FACTORIES.forEach(f => {
        const opt = document.createElement('option');
        opt.value = f.code;
        opt.textContent = f.name;
        sel.appendChild(opt);
    });
}

function populateLineDropdown() {
    const sel = document.getElementById('line-filter');
    const f = document.getElementById('factory-filter').value;
    sel.innerHTML = '<option value="ALL">All Lines' + (f === 'ALL' ? '' : ' (Factory ' + f + ')') + '</option>';
    lineCodes(f).forEach(code => {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = 'Line ' + code;
        sel.appendChild(opt);
    });
}

function onFactoryChange() {
    populateLineDropdown(); // daftar line mengikuti pabrik; pilihan line kembali ke "All Lines"
    handleFilterChange();
}

// Sidebar Toggle & Responsive State Management
function initSidebarState() {
    const sidebar = document.getElementById('app-sidebar');
    const isCollapsed = localStorage.getItem(SIDEBAR_STATE_KEY) === 'true';
    if (isCollapsed && window.innerWidth >= 1024) {
        sidebar.classList.add('sidebar-collapsed');
    }
}

function toggleSidebar(forceMobileState) {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const isDesktop = window.innerWidth >= 1024;

    if (isDesktop) {
        const collapsed = sidebar.classList.toggle('sidebar-collapsed');
        localStorage.setItem(SIDEBAR_STATE_KEY, collapsed ? 'true' : 'false');
    } else {
        const shouldOpen = typeof forceMobileState === 'boolean'
            ? forceMobileState
            : sidebar.classList.contains('-translate-x-full');

        if (shouldOpen) {
            sidebar.classList.remove('-translate-x-full');
            backdrop.classList.remove('hidden');
        } else {
            sidebar.classList.add('-translate-x-full');
            backdrop.classList.add('hidden');
        }
    }
}

// ---- API helper (Vercel serverless -> Supabase) ----
async function api(path, options = {}) {
    // Batasi pembacaan awal agar permintaan yang menggantung tidak menahan aplikasi.
    // Operasi tulis tidak dibatalkan agar tidak menimbulkan hasil yang tidak pasti.
    const { background, ...fetchOpts } = options;
    const isGet = !fetchOpts.method || fetchOpts.method.toUpperCase() === 'GET';
    const boundedRead = isGet && (path === '/api/auth' || path === '/api/rows');
    const controller = boundedRead && !fetchOpts.signal ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
    try {
        const res = await fetch(path, {
            headers: { 'Content-Type': 'application/json', ...(background ? { 'X-Background': '1' } : {}) },
            ...fetchOpts,
            ...(controller ? { signal: controller.signal } : {})
        });
        let json = null;
        try { json = await res.json(); } catch (e) { if (controller && controller.signal.aborted) throw e; }
        if (res.status === 401) {
            if (!/^\/login/.test(location.pathname)) location.href = '/login?idle=1';
            throw new Error((json && json.message) || 'Sesi berakhir, silakan login kembali.');
        }
        if (!res.ok || !json || json.status !== 'success') {
            throw new Error((json && json.message) || 'Permintaan gagal (HTTP ' + res.status + ')');
        }
        return json;
    } catch (e) {
        if (controller && controller.signal.aborted) throw new Error('Waktu koneksi habis. Periksa internet dan coba lagi.');
        throw e;
    } finally {
        if (timer !== null) clearTimeout(timer);
    }
}
function touchLastUpdated() {
    const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    document.getElementById('last-updated-text').textContent = `Terakhir diperbarui: Hari ini, ${now} WIB`;
}

async function loadAppData(silent, quiet) {
    const btnIcon = document.getElementById('refresh-icon');
    if (btnIcon && !quiet) btnIcon.classList.add('animate-spin');
    try {
        const json = await api('/api/rows', { background: !!quiet });
        if (Array.isArray(json.sheets) && json.sheets.length) applySheetConfigs(json.sheets);
        Object.keys(SHEET_CONFIG).forEach(k => {
            appData[k] = Array.isArray(json.data[k]) ? json.data[k] : [];
        });
        sheetSyncEnabled = !!json.sheetSync;
        updateConnectionBadge(true);
        touchLastUpdated();
        renderAll();
        if (quiet) return;
        const total = Object.values(appData).reduce((s, a) => s + a.length, 0);
        if (total === 0 && silent) {
            showToast('Database masih kosong. Klik ikon reset untuk memuat data contoh.');
        } else if (!silent) {
            showToast('Data berhasil dimuat ulang dari database.');
        }
    } catch (e) {
        console.error('Gagal memuat data:', e);
        updateConnectionBadge(false);
        if (!quiet) showToast('Gagal terhubung ke database: ' + e.message);
    } finally {
        if (btnIcon && !quiet) btnIcon.classList.remove('animate-spin');
    }
}

// Tombol "Sync Google Sheet": minta Apps Script sinkron dua arah, lalu muat ulang tampilan.
async function syncSheetNow() {
    if (!sheetSyncEnabled) {
        await loadAppData(false);
        showToast('Data dimuat ulang. Sinkron spreadsheet belum dikonfigurasi di server (APPS_SCRIPT_URL / SYNC_SECRET).');
        return;
    }
    const btnIcon = document.getElementById('refresh-icon');
    if (btnIcon) btnIcon.classList.add('animate-spin');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    try {
        const json = await api('/api/sync-now', { method: 'POST', signal: ctrl.signal });
        const sm = json.summary || {};
        await loadAppData(true, true);
        if (sm.status === 'busy') {
            showToast('Sinkronisasi sedang berjalan, coba lagi sebentar lagi.');
        } else if (sm.warnings && sm.warnings.length) {
            showToast('Sinkron selesai dengan peringatan: ' + sm.warnings[0]);
        } else {
            showToast(`Sinkron Google Sheet selesai (dari sheet: ${(sm.inserted || 0) + (sm.updated || 0)} baris, dari aplikasi: ${sm.appended || 0} baris).`);
        }
    } catch (e) {
        console.error(e);
        if (e.name === 'AbortError') {
            showToast('Sinkron lebih dari 45 detik; kemungkinan masih berjalan di Google Sheet. Tunggu 1-2 menit lalu muat ulang. Admin bisa membuka /api/sync-check untuk diagnosa.');
        } else {
            showToast('Sinkron Google Sheet gagal: ' + e.message);
        }
    } finally {
        clearTimeout(timer);
        if (btnIcon) btnIcon.classList.remove('animate-spin');
    }
}

// Beri tahu bila perubahan tersimpan di database tetapi belum masuk ke Google Sheet
function notifySheetResult(sheet) {
    if (sheet && sheet.ok === false) {
        showToast('Tersimpan di database, tetapi belum masuk ke spreadsheet (' + (sheet.error || 'error') + '). Akan dicoba lagi otomatis.');
    }
}

async function resetDemoData() {
    if (!confirm('Ini akan MENGHAPUS SEMUA data di database dan menggantinya dengan data contoh. Lanjutkan?')) return;
    try {
        await api('/api/seed', { method: 'POST', body: JSON.stringify({ data: DEFAULT_DATA }) });
        await loadAppData(true);
        showToast('Data contoh berhasil dimuat ke database.');
        if (sheetSyncEnabled) {
            // Rapikan Google Sheet agar sama dengan data contoh (best effort)
            try { await api('/api/sync-now', { method: 'POST' }); } catch (e) { console.warn('Sync setelah reset gagal:', e); }
        }
    } catch (e) {
        showToast('Gagal memuat data contoh: ' + e.message);
    }
}

// 5. NAVIGATION & FILTERING
function switchTab(tabId) {
    if (tabId !== currentTab) currentPage = 1;
    currentTab = tabId;

    refreshTabHighlight();

    const headerTitle = document.getElementById('header-page-title');
    const headerBreadcrumb = document.getElementById('header-breadcrumb');
    if (tabId === 'overview') {
        headerTitle.textContent = 'Overview Dashboard';
        headerBreadcrumb.textContent = 'Executive Summary';
    } else {
        headerTitle.textContent = SHEET_CONFIG[tabId].title;
        headerBreadcrumb.textContent = SHEET_CONFIG[tabId].sheetName;
    }

    const overviewEl = document.getElementById('view-overview');
    const sheetEl = document.getElementById('view-sheet');
    const addBtn = document.getElementById('add-row-btn');

    if (tabId === 'overview') {
        overviewEl.classList.remove('hidden');
        sheetEl.classList.add('hidden');
        addBtn.classList.add('hidden');
    } else {
        overviewEl.classList.add('hidden');
        sheetEl.classList.remove('hidden');
        addBtn.classList.remove('hidden');
    }

    if (window.innerWidth < 1024) {
        toggleSidebar(false);
    }

    renderAll();
}

// Quick add from Overview: jump to the sheet, then open the form
function quickAdd(sheetKey) {
    switchTab(sheetKey);
    openRowModal();
}

function handleFilterChange() {
    selectedFactory = document.getElementById('factory-filter').value;
    selectedLine = document.getElementById('line-filter').value;
    searchQuery = document.getElementById('search-input').value.trim().toLowerCase();
    dateFrom = document.getElementById('date-from').value;
    dateTo = document.getElementById('date-to').value;
    if (dateFrom && dateTo && dateFrom > dateTo) { const t = dateFrom; dateFrom = dateTo; dateTo = t; } // tertukar -> dibalik
    document.getElementById('clear-date-btn').classList.toggle('hidden', !(dateFrom || dateTo));
    currentPage = 1;

    const clearBtn = document.getElementById('clear-search-btn');
    if (searchQuery.length > 0) {
        clearBtn.classList.remove('hidden');
    } else {
        clearBtn.classList.add('hidden');
    }

    renderAll();
}

/* ---------------- Filter tanggal global ---------------- */

function localDateStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function applyDatePreset() {
    const preset = document.getElementById('date-preset').value;
    const now = new Date();
    const day = (offset) => localDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset));
    let from = '', to = '';
    if (preset === 'today') { from = to = day(0); }
    else if (preset === '7d') { from = day(6); to = day(0); }
    else if (preset === '30d') { from = day(29); to = day(0); }
    else if (preset === 'month') { from = localDateStr(new Date(now.getFullYear(), now.getMonth(), 1)); to = day(0); }
    else if (preset === 'custom') { from = document.getElementById('date-from').value; to = document.getElementById('date-to').value; }
    document.getElementById('date-from').value = from;
    document.getElementById('date-to').value = to;
    handleFilterChange();
}

function onDateInput() {
    document.getElementById('date-preset').value = 'custom';
    handleFilterChange();
}

function clearDateFilter() {
    document.getElementById('date-preset').value = 'all';
    document.getElementById('date-from').value = '';
    document.getElementById('date-to').value = '';
    handleFilterChange();
}

// Normalisasi nilai tanggal dari DB/sheet ke 'YYYY-MM-DD' ('' bila tidak terbaca)
function normDate(v) {
    const s = String(v === undefined || v === null ? '' : v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); // dd/mm/yyyy
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return '';
}

// Jumlah defect teratas yang ditampilkan untuk SETIAP line di Dashboard. Ubah angka ini untuk menampilkan lebih/kurang.
const TOP_DEFECT_PER_LINE = 3;

// Ambil TOP_DEFECT_PER_LINE catatan defect dengan jumlah terbesar untuk setiap line (setelah filter dashboard diterapkan).
// Urutan: line dengan defect terbesar di atas; di dalam satu line diurutkan dari jumlah terbesar.
function topDefectsPerLine(rows) {
    const perLine = new Map();
    let skipped = 0;
    rows.forEach(row => {
        const rawLine = String(row['Line'] ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
        const match = rawLine.match(/\b([A-Z])\s*0*(\d{1,2})\b/);
        const line = match ? match[1] + match[2].padStart(2, '0') : rawLine;
        const rawQty = row['Jumlah Defect'];
        const qty = rawQty === null || rawQty === undefined || String(rawQty).trim() === '' ? NaN : Number(rawQty);
        if (!line || !Number.isFinite(qty) || qty < 0) { skipped++; return; }
        if (!perLine.has(line)) perLine.set(line, []);
        perLine.get(line).push({ line, qty, date: normDate(row['Tanggal']), row });
    });
    const groups = [...perLine.values()].map(list =>
        list.sort((a, b) => b.qty - a.qty || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, TOP_DEFECT_PER_LINE)
    );
    groups.sort((a, b) => b[0].qty - a[0].qty || a[0].line.localeCompare(b[0].line));
    return { items: [].concat(...groups), skipped };
}

function matchesDateFilter(row, sheetKey) {
    if (!dateFrom && !dateTo) return true;
    const cfg = SHEET_CONFIG[sheetKey];
    const field = cfg && cfg.dateField;
    if (!field) return true; // sheet tanpa kolom tanggal tidak ikut difilter
    const d = normDate(row[field]);
    if (!d) return false; // baris tanpa tanggal disembunyikan saat filter tanggal aktif
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    return true;
}

function clearSearch() {
    document.getElementById('search-input').value = '';
    handleFilterChange();
}

// Helper: Normalize Line string (e.g., "B8" -> "B08", "B12 - Mod 03" -> matches "B12")
function matchesLineFilter(row, sheetKey) {
    if (selectedLine === 'ALL' && selectedFactory === 'ALL') return true;
    const cfg = SHEET_CONFIG[sheetKey];
    if (cfg && !cfg.columns.includes('Line') && sheetKey !== 'attachment_monitoring') return true; // sheet tanpa kolom Line
    const rawLine = sheetKey === 'attachment_monitoring'
        ? String(row['Line'] || row['Module'] || '')
        : String(row['Line'] || '');

    // "B8" -> "B08", "d3" -> "D03", "B12 - Mod 03" tetap cocok dengan B12
    const normalizedRowLine = rawLine.toUpperCase().replace(/\b([A-Z])(\d)\b/g, '$10$2');
    if (selectedFactory !== 'ALL' && !new RegExp('\\b' + selectedFactory + '\\d').test(normalizedRowLine)) return false;
    return selectedLine === 'ALL' || normalizedRowLine.includes(selectedLine);
}

function matchesSearchFilter(row) {
    if (!searchQuery) return true;
    return Object.values(row).some(val =>
        String(val).toLowerCase().includes(searchQuery)
    );
}

function getFilteredRows(sheetKey) {
    const rows = appData[sheetKey] || [];
    return rows.filter(row => matchesLineFilter(row, sheetKey) && matchesDateFilter(row, sheetKey) && matchesSearchFilter(row));
}

/* ---------------- Sort tanggal per halaman ---------------- */
// Tiap sheet punya urutan sendiri, tersimpan per browser: { field: 'Tanggal', dir: 'desc' | 'asc' }.
//  - Belum pernah dipilih  -> OTOMATIS tanggal terbaru di atas (kolom tanggal pertama di sheet itu)
//  - Dipilih "Urutan asli" -> { field: '', dir: '' } (urutan data apa adanya)
// Untuk mengubah urutan bawaan saat aplikasi dibuka, ubah DEFAULT_SORT_DIR ('desc' = terbaru di atas, 'asc' = terlama di atas, '' = urutan asli).
const DEFAULT_SORT_DIR = 'desc';
let sheetSort = {};
try { sheetSort = JSON.parse(localStorage.getItem('hoga_sheet_sort') || '{}') || {}; } catch (e) { sheetSort = {}; }

function dateFieldsOf(sheetKey) {
    const cfg = SHEET_CONFIG[sheetKey];
    return cfg ? cfg.fields.filter(f => f.type === 'date') : [];
}

// Urutan yang berlaku untuk sheet ini (null = urutan asli)
function effectiveSort(sheetKey) {
    const dfs = dateFieldsOf(sheetKey);
    if (!dfs.length) return null;
    const s = sheetSort[sheetKey];
    if (s) {
        if (!s.field) return null; // sengaja dipilih "Urutan asli"
        return dfs.some(f => f.key === s.field) ? s : null;
    }
    if (!DEFAULT_SORT_DIR) return null;
    const preferred = dfs.find(f => f.key === 'Tanggal') || dfs[0];
    return { field: preferred.key, dir: DEFAULT_SORT_DIR };
}

function getSortedRows(sheetKey) {
    const rows = getFilteredRows(sheetKey);
    const s = effectiveSort(sheetKey);
    if (!s) return rows;
    const mul = s.dir === 'asc' ? 1 : -1;
    return rows
        .map((r, i) => ({ r, i, d: normDate(r[s.field]) }))
        .sort((a, b) => {
            if (!a.d && !b.d) return a.i - b.i;
            if (!a.d) return 1;   // baris tanpa tanggal selalu di bawah
            if (!b.d) return -1;
            return a.d === b.d ? a.i - b.i : (a.d < b.d ? -mul : mul);
        })
        .map(x => x.r);
}

function setSheetSort(sheetKey, field, dir) {
    sheetSort[sheetKey] = { field: field || '', dir: dir || '' };
    try { localStorage.setItem('hoga_sheet_sort', JSON.stringify(sheetSort)); } catch (e) { /* abaikan */ }
    currentPage = 1;
    renderAll();
}

function changeSheetSort() {
    const v = document.getElementById('sheet-sort').value;
    if (!v) return setSheetSort(currentTab, null, null);
    const i = v.lastIndexOf('|');
    setSheetSort(currentTab, v.slice(0, i), v.slice(i + 1));
}

// Klik judul kolom tanggal: terbaru -> terlama -> urutan asli
function toggleDateSort(field) {
    const s = effectiveSort(currentTab);
    if (!s || s.field !== field) return setSheetSort(currentTab, field, 'desc');
    if (s.dir === 'desc') return setSheetSort(currentTab, field, 'asc');
    return setSheetSort(currentTab, null, null);
}

function renderSortControl(sheetKey) {
    const wrap = document.getElementById('sheet-sort-wrap');
    const sel = document.getElementById('sheet-sort');
    if (!wrap || !sel) return;
    const dfs = dateFieldsOf(sheetKey);
    if (!dfs.length) { wrap.classList.add('hidden'); wrap.classList.remove('flex'); return; }
    wrap.classList.remove('hidden'); wrap.classList.add('flex');
    const cur = effectiveSort(sheetKey);
    let html = `<option value="" ${cur ? '' : 'selected'}>Urutan asli</option>`;
    dfs.forEach(f => {
        ['desc', 'asc'].forEach(dir => {
            const on = cur && cur.field === f.key && cur.dir === dir;
            html += `<option value="${escapeAttr(f.key)}|${dir}" ${on ? 'selected' : ''}>${escapeHtml(f.label)}: ${dir === 'desc' ? 'Terbaru → Terlama' : 'Terlama → Terbaru'}</option>`;
        });
    });
    sel.innerHTML = html;
}

// 6. MAIN RENDER ORCHESTRATOR
function renderAll() {
    updateTabBadges();
    if (currentTab === 'overview') {
        renderOverviewDashboard();
    } else {
        renderSheetTable(currentTab);
    }
    refreshIcons();
}

function updateTabBadges() {
    Object.keys(SHEET_CONFIG).forEach(key => {
        const badge = document.getElementById(`badge-${key}`);
        if (badge) {
            badge.textContent = getFilteredRows(key).length;
        }
    });
}

// 7. OVERVIEW DASHBOARD RENDERING
function renderOverviewDashboard() {
    const rows3D = getFilteredRows('3d_attachment');
    const rowsAtt = getFilteredRows('attachment_monitoring');
    const rowsHangtag = getFilteredRows('balance_hangtag');
    const rowsBalancing = getFilteredRows('line_balancing');
    const rowsDefect = getFilteredRows('defect_monitoring');

    const total3DQty = rows3D.reduce((sum, r) => sum + (Number(r['Qty']) || 0), 0);
    const approvedAtt = rowsAtt.filter(r => String(r['Opini Technisi']).toLowerCase().includes('ok')).length;
    const calcBalance = r => Math.max(0, (Number(r['QTY Per Delivery Date']) || 0) - (Number(r['Total Output']) || 0));
    const totalBalance = rowsHangtag.reduce((sum, r) => sum + calcBalance(r), 0);
    const activePOs = rowsHangtag.filter(r => calcBalance(r) > 0).length;
    const totalDefects = rowsDefect.reduce((sum, r) => sum + (Number(r['Jumlah Defect']) || 0), 0);

    const kpiContainer = document.getElementById('kpi-cards-container');
    kpiContainer.innerHTML = `
        <div onclick="switchTab('3d_attachment')" class="cursor-pointer bg-white rounded-xl border border-slate-200 p-4 shadow-2xs hover:border-purple-400 transition group">
            <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-500">3D Attachment Req</span>
                <div class="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-105 transition">
                    <i data-lucide="box" class="w-4 h-4"></i>
                </div>
            </div>
            <div class="mt-2 flex items-baseline gap-2">
                <span class="text-2xl font-extrabold text-slate-900">${total3DQty}</span>
                <span class="text-xs font-medium text-slate-500">pcs (${rows3D.length} item)</span>
            </div>
            <div class="mt-2 flex items-center justify-between">
                <span class="text-[11px] font-medium text-purple-600 flex items-center gap-1">
                    <span>Lihat permintaan 3D</span> <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </span>
                <button onclick="event.stopPropagation(); quickAdd('3d_attachment')" title="Tambah data" class="w-6 h-6 rounded-md bg-purple-50 hover:bg-purple-100 text-purple-700 flex items-center justify-center transition">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>

        <div onclick="switchTab('attachment_monitoring')" class="cursor-pointer bg-white rounded-xl border border-slate-200 p-4 shadow-2xs hover:border-cyan-400 transition group">
            <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-500">Attachment Evaluasi</span>
                <div class="w-8 h-8 rounded-lg bg-cyan-50 text-cyan-600 flex items-center justify-center group-hover:scale-105 transition">
                    <i data-lucide="wrench" class="w-4 h-4"></i>
                </div>
            </div>
            <div class="mt-2 flex items-baseline gap-2">
                <span class="text-2xl font-extrabold text-slate-900">${approvedAtt}<span class="text-base font-semibold text-slate-400">/${rowsAtt.length}</span></span>
                <span class="text-xs font-semibold text-emerald-600">Approved</span>
            </div>
            <div class="mt-2 flex items-center justify-between">
                <span class="text-[11px] font-medium text-cyan-600 flex items-center gap-1">
                    <span>Cek Pre-layout vs Actual</span> <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </span>
                <button onclick="event.stopPropagation(); quickAdd('attachment_monitoring')" title="Tambah data" class="w-6 h-6 rounded-md bg-cyan-50 hover:bg-cyan-100 text-cyan-700 flex items-center justify-center transition">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>

        <div onclick="switchTab('balance_hangtag')" class="cursor-pointer bg-white rounded-xl border border-slate-200 p-4 shadow-2xs hover:border-emerald-400 transition group">
            <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-500">Sisa Balance Hangtag</span>
                <div class="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition">
                    <i data-lucide="tag" class="w-4 h-4"></i>
                </div>
            </div>
            <div class="mt-2 flex items-baseline gap-2">
                <span class="text-2xl font-extrabold text-slate-900">${totalBalance.toLocaleString('id-ID')}</span>
                <span class="text-xs font-medium text-slate-500">pcs (${activePOs} PO aktif)</span>
            </div>
            <div class="mt-2 flex items-center justify-between">
                <span class="text-[11px] font-medium text-emerald-600 flex items-center gap-1">
                    <span>Pantau jadwal delivery</span> <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </span>
                <button onclick="event.stopPropagation(); quickAdd('balance_hangtag')" title="Tambah data" class="w-6 h-6 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center transition">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>

        <div onclick="switchTab('line_balancing')" class="cursor-pointer bg-white rounded-xl border border-slate-200 p-4 shadow-2xs hover:border-amber-400 transition group">
            <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-500">Line Balancing Issues</span>
                <div class="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition">
                    <i data-lucide="git-merge" class="w-4 h-4"></i>
                </div>
            </div>
            <div class="mt-2 flex items-baseline gap-2">
                <span class="text-2xl font-extrabold text-slate-900">${rowsBalancing.length}</span>
                <span class="text-xs font-semibold text-amber-600">Action Plan</span>
            </div>
            <div class="mt-2 flex items-center justify-between">
                <span class="text-[11px] font-medium text-amber-600 flex items-center gap-1">
                    <span>Lihat bottleneck & solusi</span> <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </span>
                <button onclick="event.stopPropagation(); quickAdd('line_balancing')" title="Tambah data" class="w-6 h-6 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-700 flex items-center justify-center transition">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>

        <div onclick="switchTab('defect_monitoring')" class="cursor-pointer bg-white rounded-xl border border-slate-200 p-4 shadow-2xs hover:border-rose-400 transition group">
            <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-500">Total Defect Tercatat</span>
                <div class="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-105 transition">
                    <i data-lucide="alert-triangle" class="w-4 h-4"></i>
                </div>
            </div>
            <div class="mt-2 flex items-baseline gap-2">
                <span class="text-2xl font-extrabold text-rose-600">${totalDefects}</span>
                <span class="text-xs font-medium text-slate-500">pcs (${rowsDefect.length} kasus)</span>
            </div>
            <div class="mt-2 flex items-center justify-between">
                <span class="text-[11px] font-medium text-rose-600 flex items-center gap-1">
                    <span>Analisa operator & proses</span> <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </span>
                <button onclick="event.stopPropagation(); quickAdd('defect_monitoring')" title="Tambah data" class="w-6 h-6 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center transition">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>
    `;

    // Balance Hangtag Progress Bars
    const hangtagBarsEl = document.getElementById('overview-hangtag-bars');
    if (rowsHangtag.length === 0) {
        hangtagBarsEl.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">Tidak ada data Balance Hangtag untuk filter ini.</p>`;
    } else {
        hangtagBarsEl.innerHTML = rowsHangtag.map(r => {
            const order = Number(r['QTY Per Delivery Date']) || 1;
            const output = Number(r['Total Output']) || 0;
            const balance = Math.max(0, (Number(r['QTY Per Delivery Date']) || 0) - (Number(r['Total Output']) || 0));
            const pct = Math.min(100, Math.round((output / order) * 100));
            const isShortage = String(r['Remarks']).toLowerCase().includes('shortage');
            const barColor = balance === 0 ? 'bg-emerald-500' : (isShortage ? 'bg-rose-500' : 'bg-blue-600');
            const statusBadge = balance === 0
                ? '<span class="px-2 py-0.5 text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md">Completed</span>'
                : (isShortage
                    ? '<span class="px-2 py-0.5 text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 rounded-md">Shortage</span>'
                    : '<span class="px-2 py-0.5 text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 rounded-md">On Track</span>');

            return `
                <div class="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                    <div class="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <div class="flex items-center gap-2">
                            <span class="px-2 py-0.5 text-[11px] font-bold bg-slate-800 text-white rounded">${escapeHtml(r['Line'])}</span>
                            <span class="text-xs font-bold text-slate-800">${escapeHtml(r['Buyer'])}</span>
                            <span class="text-xs text-slate-500">&bull; ${escapeHtml(r['Style'])} (${escapeHtml(r['PO#'])})</span>
                        </div>
                        <div class="flex items-center gap-2">
                            ${statusBadge}
                            <span class="text-xs font-bold text-slate-700">${pct}%</span>
                        </div>
                    </div>
                    <div class="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                        <div class="${barColor} h-2 rounded-full transition-all duration-500" style="width: ${pct}%"></div>
                    </div>
                    <div class="flex items-center justify-between mt-1.5 text-[11px] text-slate-500">
                        <span>Output Sewing: <strong class="text-slate-700">${output.toLocaleString('id-ID')}</strong> / ${order.toLocaleString('id-ID')} pcs</span>
                        <span>Sisa Balance: <strong class="${balance > 0 ? 'text-amber-700' : 'text-emerald-700'}">${balance.toLocaleString('id-ID')} pcs</strong> (CRD/HOD: ${escapeHtml(r['Delivery Date'])})</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Top Defect: satu catatan dengan jumlah tertinggi per line.
    const defectBarsEl = document.getElementById('overview-defect-bars');
    const { items: topDefects, skipped: skippedDefects } = topDefectsPerLine(rowsDefect);
    const skippedNote = skippedDefects
        ? '<p class="text-[11px] text-amber-700">' + skippedDefects + ' baris tidak ditampilkan karena line kosong atau jumlah defect tidak valid.</p>'
        : '';
    if (!topDefects.length) {
        defectBarsEl.innerHTML = '<p class="text-xs text-slate-400 py-6 text-center">Tidak ada data Defect yang valid untuk filter ini.</p>' + skippedNote;
    } else {
        defectBarsEl.innerHTML = `
            <p class="text-[11px] text-slate-400 sm:hidden">Geser tabel ke samping untuk melihat semua kolom.</p>
            <div class="overflow-x-auto">
                <table class="w-full min-w-[560px] border-collapse text-left text-xs" aria-label="Top defect per line">
                    <thead>
                        <tr class="border-b border-slate-200 text-[11px] text-slate-500">
                            <th scope="col" class="py-2 pr-3 font-semibold">Nama Operator</th>
                            <th scope="col" class="py-2 pr-3 font-semibold">Proses</th>
                            <th scope="col" class="py-2 pr-3 font-semibold">Defect</th>
                            <th scope="col" class="py-2 font-semibold text-right whitespace-nowrap">Jumlah Defect</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${topDefects.map(({ line, qty, row }) => `
                            <tr class="border-b border-slate-100 last:border-0 align-top">
                                <td class="py-2.5 pr-3 font-semibold text-slate-800">
                                    ${escapeHtml(String(row['Nama Operator'] ?? '').trim() || '-')}
                                    <span class="block mt-1 text-[10px] font-bold text-rose-700">Line ${escapeHtml(line)}</span>
                                </td>
                                <td class="py-2.5 pr-3 text-slate-600">${escapeHtml(String(row['Proses'] ?? '').trim() || '-')}</td>
                                <td class="py-2.5 pr-3 text-slate-700">${escapeHtml(String(row['Defect'] ?? '').trim() || '-')}</td>
                                <td class="py-2.5 text-right font-extrabold text-rose-600 whitespace-nowrap">${qty.toLocaleString('id-ID')} pcs</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
            ${skippedNote}
        `;
    }

    // Line Balancing List
    const balancingListEl = document.getElementById('overview-balancing-list');
    balancingListEl.innerHTML = rowsBalancing.length === 0
        ? `<p class="text-xs text-slate-400 p-6 text-center">Tidak ada issue Line Balancing.</p>`
        : rowsBalancing.slice(0, 4).map(r => `
            <div class="p-4 hover:bg-slate-50 transition">
                <div class="flex items-center justify-between gap-2 mb-1">
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-800 rounded">${escapeHtml(r['Line'])}</span>
                        <span class="text-xs font-bold text-slate-800">${escapeHtml(r['Process'])}</span>
                        <span class="text-[11px] text-slate-500">&bull; ${escapeHtml(r['Nama'])}</span>
                    </div>
                    <span class="text-[11px] font-bold px-2 py-0.5 bg-slate-100 text-slate-700 rounded">Out: ${escapeHtml(r['Output Module'])}/jam</span>
                </div>
                <p class="text-xs text-rose-600 font-medium mt-1">Issue: ${escapeHtml(r['Issue'])}</p>
                <p class="text-xs text-emerald-700 mt-0.5">Action: ${escapeHtml(r['Corrective Action'])}</p>
            </div>
        `).join('');

    // Attachment Evaluations List
    const attListEl = document.getElementById('overview-attachment-list');
    attListEl.innerHTML = rowsAtt.length === 0
        ? `<p class="text-xs text-slate-400 p-6 text-center">Tidak ada data Attachment Monitoring.</p>`
        : rowsAtt.slice(0, 4).map(r => {
            const isOk = String(r['Opini Technisi']).toLowerCase().includes('ok');
            const badgeCls = isOk
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200';
            return `
                <div class="p-4 hover:bg-slate-50 transition">
                    <div class="flex items-center justify-between gap-2 mb-1">
                        <div class="flex items-center gap-2">
                            <span class="px-2 py-0.5 text-[11px] font-bold bg-cyan-100 text-cyan-800 rounded">${escapeHtml(r['Line'] ? r['Line'] + ' · ' + r['Module'] : r['Module'])}</span>
                            <span class="text-xs font-bold text-slate-800">${escapeHtml(r['Proses'])}</span>
                        </div>
                        <span class="px-2 py-0.5 text-[10px] font-bold border rounded-md ${badgeCls}">${escapeHtml(r['Opini Technisi'])}</span>
                    </div>
                    <div class="flex items-center gap-3 text-[11px] text-slate-600 mt-1">
                        <span>Standar: <strong>${escapeHtml(r['Standar'])}</strong></span>
                        <span>Pre-layout: <strong class="text-slate-500">${escapeHtml(r['Pre-layout'])}</strong></span>
                        <span>Actual: <strong class="text-blue-700">${escapeHtml(r['Actual'])}</strong></span>
                    </div>
                    <p class="text-[11px] text-slate-500 mt-1 italic">"${escapeHtml(r['REMARKS'])}"</p>
                </div>
            `;
        }).join('');
}

// 8. SHEET TABLE RENDERING
function renderSheetTable(sheetKey) {
    const config = SHEET_CONFIG[sheetKey];
    const filteredRows = getSortedRows(sheetKey);
    renderSortControl(sheetKey);

    document.getElementById('sheet-title').textContent = config.title;
    document.getElementById('sheet-subtitle').textContent = config.subtitle;
    document.getElementById('sheet-row-count').textContent = `${filteredRows.length} Baris`;

    const iconWrap = document.getElementById('sheet-header-icon');
    iconWrap.innerHTML = `<i data-lucide="${config.icon}" class="w-5 h-5"></i>`;

    renderSheetQuickStats(sheetKey, filteredRows);

    const thead = document.getElementById('table-head');
    thead.innerHTML = `
        <tr>
            ${config.columns.map(col => {
                const isDate = dateFieldsOf(sheetKey).some(f => f.key === col);
                if (!isDate) return `<th class="px-3.5 py-3 whitespace-nowrap border-b border-slate-700 bg-slate-900">${escapeHtml(col)}</th>`;
                const s = effectiveSort(sheetKey);
                const arrow = s && s.field === col ? (s.dir === 'asc' ? '▲' : '▼') : '↕';
                return `<th class="px-3.5 py-3 whitespace-nowrap border-b border-slate-700 bg-slate-900">
                    <button type="button" onclick="toggleDateSort('${escapeAttr(col)}')" title="Klik untuk urutkan berdasarkan ${escapeAttr(col)}"
                            class="inline-flex items-center gap-1 hover:text-sky-300 transition ${s && s.field === col ? 'text-sky-300' : ''}">${escapeHtml(col)} <span class="text-[10px] opacity-80">${arrow}</span></button></th>`;
            }).join('')}
            <th class="px-3.5 py-3 text-right whitespace-nowrap border-b border-slate-700 bg-slate-900">Aksi</th>
        </tr>
    `;

    const tbody = document.getElementById('table-body');
    const emptyState = document.getElementById('table-empty-state');

    if (filteredRows.length === 0) {
        tbody.innerHTML = '';
        emptyState.classList.remove('hidden');
        renderPagination(0);
        return;
    }
    emptyState.classList.add('hidden');

    const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;
    const pageRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    renderPagination(filteredRows.length);

    tbody.innerHTML = pageRows.map((row) => {
        const originalIndex = appData[sheetKey].indexOf(row);

        const cellsHtml = config.columns.map(col => {
            const val = row[col] !== undefined && row[col] !== null ? row[col] : '-';
            return `<td class="px-3.5 py-3 align-middle">${formatCellContent(sheetKey, col, val, row)}</td>`;
        }).join('');

        return `
            <tr class="hover:bg-blue-50/40 transition">
                ${cellsHtml}
                <td class="px-3.5 py-3 text-right whitespace-nowrap align-middle">
                    <div class="inline-flex items-center gap-1">
                        ${sheetKey === '3d_attachment' ? `
                        <button onclick="openStatusHistory(${Number(row._id)})" title="Riwayat Status"
                                class="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition">
                            <i data-lucide="history" class="w-3.5 h-3.5"></i>
                        </button>` : ''}
                        <button onclick="openRowModal(${originalIndex})" title="Edit Baris"
                                class="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition">
                            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                        </button>
                        <button onclick="deleteRow(${originalIndex})" title="Hapus Baris"
                                class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

/* ---------------- Pagination ---------------- */

function renderPagination(total) {
    const bar = document.getElementById('pagination-bar');
    if (!bar) return;
    if (!total) { bar.classList.add('hidden'); bar.classList.remove('flex'); return; }
    bar.classList.remove('hidden'); bar.classList.add('flex');

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const from = (currentPage - 1) * pageSize + 1;
    const to = Math.min(total, currentPage * pageSize);
    document.getElementById('page-info').textContent = `Menampilkan ${from}-${to} dari ${total} data`;
    document.getElementById('page-size').value = String(pageSize);

    // Nomor halaman: selalu 1 dan terakhir, plus 2 halaman di kiri/kanan halaman aktif
    const pages = [];
    for (let p = 1; p <= totalPages; p++) {
        if (p === 1 || p === totalPages || Math.abs(p - currentPage) <= 2) pages.push(p);
        else if (pages[pages.length - 1] !== '...') pages.push('...');
    }
    const btn = 'min-w-[28px] px-2 py-1 rounded-lg border text-xs font-semibold transition';
    const navBtn = (label, target, disabled) =>
        `<button ${disabled ? 'disabled' : `onclick="goToPage(${target})"`} class="${btn} bg-white border-slate-300 ${disabled ? 'text-slate-300 cursor-not-allowed' : 'text-slate-700 hover:bg-slate-100'}">${label}</button>`;
    document.getElementById('page-buttons').innerHTML =
        navBtn('&laquo; Sebelumnya', currentPage - 1, currentPage <= 1) +
        pages.map(p => p === '...'
            ? '<span class="px-1 text-slate-400">...</span>'
            : `<button onclick="goToPage(${p})" class="${btn} ${p === currentPage ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'}">${p}</button>`
        ).join('') +
        navBtn('Berikutnya &raquo;', currentPage + 1, currentPage >= totalPages);
}

function goToPage(p) {
    currentPage = p;
    renderAll();
    const wrap = document.querySelector('.table-sticky-header');
    if (wrap) wrap.scrollTop = 0;
}

function changePageSize() {
    pageSize = Number(document.getElementById('page-size').value) || 25;
    try { localStorage.setItem('hoga_page_size', String(pageSize)); } catch (e) { /* abaikan */ }
    currentPage = 1;
    renderAll();
}

function renderSheetQuickStats(sheetKey, rows) {
    const container = document.getElementById('sheet-quick-stats');
    container.innerHTML = ''; // kosongkan dulu, supaya isi halaman sebelumnya tidak tertinggal
    if (sheetKey === '3d_attachment') {
        const sumQty = rows.reduce((s, r) => s + (Number(r['Qty']) || 0), 0);
        const cnt = s => rows.filter(r => statusOf(r) === s).length;
        container.innerHTML = `
            <span class="px-3 py-1 text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200 rounded-lg">Total Qty Request: ${sumQty} pcs</span>
            <span class="px-3 py-1 text-xs font-bold ${STATUS_STYLE['Waiting Approval'].chip} rounded-lg">Waiting Approval: ${cnt('Waiting Approval')}</span>
            <span class="px-3 py-1 text-xs font-bold ${STATUS_STYLE['In Progress'].chip} rounded-lg">In Progress: ${cnt('In Progress')}</span>
            <span class="px-3 py-1 text-xs font-bold ${STATUS_STYLE['Done'].chip} rounded-lg">Done: ${cnt('Done')}</span>`;
    } else if (sheetKey === 'attachment_monitoring') {
        const okCount = rows.filter(r => String(r['Opini Technisi']).toLowerCase().includes('ok')).length;
        container.innerHTML = `
            <span class="px-3 py-1 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg">Approved: ${okCount}</span>
            <span class="px-3 py-1 text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded-lg">Action Needed: ${rows.length - okCount}</span>
        `;
    }
}

function formatCellContent(sheetKey, col, val, row) {
    const strVal = String(val);

    if (col === 'Line') {
        return `<span class="inline-flex items-center px-2 py-0.5 text-xs font-bold bg-slate-800 text-white rounded-md">${escapeHtml(strVal)}</span>`;
    }

    if (col === 'No' || col === 'No.') {
        return `<span class="font-semibold text-slate-500">${escapeHtml(strVal)}</span>`;
    }

    if (col === 'Foto') {
        const imgUrl = strVal.startsWith('http')
            ? strVal
            : `https://placehold.co/600x400/1e293b/38bdf8?text=${encodeURIComponent(row['Proses'] || 'Attachment')}`;
        const caption = `${[row['Line'], row['Module']].filter(Boolean).join(' · ')} - ${row['Proses'] || ''} (${row['Nama OP'] || ''})`;
        return `
            <button onclick="openPhotoModal('${escapeAttr(imgUrl)}', '${escapeAttr(caption)}')"
                    class="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-cyan-50 hover:bg-cyan-100 text-cyan-700 border border-cyan-200 rounded-lg transition whitespace-nowrap">
                <i data-lucide="image" class="w-3.5 h-3.5"></i>
                <span>Lihat Foto</span>
            </button>
        `;
    }

    if (STATUS_BADGE_COLS(sheetKey, col)) {
        return renderBadgeStatus(col, strVal);
    }

    if (col === 'Opini Technisi') {
        const isOk = strVal.toLowerCase().includes('ok');
        const cls = isOk
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-amber-50 text-amber-700 border-amber-200';
        return `<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-bold border rounded-full whitespace-nowrap ${cls}">${escapeHtml(strVal)}</span>`;
    }

    if (sheetKey === 'balance_hangtag') {
        if (['Order QTY', 'Prod QTY', 'QTY Per Delivery Date', 'Total Output'].includes(col)) {
            return `<span class="font-semibold tabular-nums">${(Number(val) || 0).toLocaleString('id-ID')}</span>`;
        }
        if (col === 'Balance') {
            const num = Number(val) || 0;
            const isShortage = String(row['Remarks'] || '').toLowerCase().includes('shortage');
            if (num === 0) {
                return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full">0 (Completed)</span>`;
            } else if (isShortage) {
                return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 rounded-full">${num.toLocaleString('id-ID')} (Shortage)</span>`;
            } else {
                return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 rounded-full">${num.toLocaleString('id-ID')}</span>`;
            }
        }
    }

    if (col === 'Jumlah Defect') {
        const num = Number(val) || 0;
        const badgeCls = num >= 8
            ? 'bg-rose-100 text-rose-800 border-rose-300'
            : 'bg-amber-50 text-amber-800 border-amber-200';
        return `<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-extrabold border rounded-full ${badgeCls}">${num} pcs</span>`;
    }

    if (sheetKey === '3d_attachment' && col === 'Status') {
        return renderStatusControl(row);
    }

    if (sheetKey === '3d_attachment' && col === 'Qty') {
        return `<span class="font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-md">${escapeHtml(strVal)} pcs</span>`;
    }

    if (col === 'Issue') {
        return `<span class="text-rose-700 font-medium block min-w-[180px]">${escapeHtml(strVal)}</span>`;
    }
    if (col === 'Corrective Action') {
        return `<span class="text-emerald-800 font-medium block min-w-[180px]">${escapeHtml(strVal)}</span>`;
    }

    return `<span class="whitespace-nowrap">${escapeHtml(strVal)}</span>`;
}

// Badge berwarna untuk kolom status (Pre-layout / PP Approval / Overline / Chief Sample)
function STATUS_BADGE_COLS(sheetKey, col) {
    const f = (SHEET_CONFIG[sheetKey] && SHEET_CONFIG[sheetKey].fields || []).find(x => x.key === col);
    return !!(f && f.badge);
}
function renderBadgeStatus(col, v) {
    if (!v) return '<span class="text-slate-300">-</span>';
    const map = {
        'Done': 'bg-emerald-50 text-emerald-700 border-emerald-200',
        'In Progress': 'bg-blue-50 text-blue-700 border-blue-200',
        'Pending': 'bg-amber-50 text-amber-700 border-amber-200',
        'Not Started': 'bg-slate-100 text-slate-600 border-slate-200',
        'N/A': 'bg-zinc-50 text-zinc-400 border-zinc-200',
        'O': 'bg-emerald-50 text-emerald-700 border-emerald-200',
        'X': 'bg-rose-50 text-rose-700 border-rose-200'
    };
    const cls = map[v] || 'bg-slate-50 text-slate-600 border-slate-200';
    return `<span class="inline-flex items-center px-2.5 py-0.5 text-xs font-bold border rounded-full whitespace-nowrap ${cls}">${escapeHtml(v)}</span>`;
}

// 9. ADD / EDIT / DELETE ROW CRUD
function openRowModal(editIndex) {
    if (currentTab === 'overview') return;
    if (typeof editIndex !== 'number') editIndex = -1;

    const config = SHEET_CONFIG[currentTab];
    const isEdit = editIndex >= 0;
    const rows = appData[currentTab] || [];

    document.getElementById('edit-row-index').value = editIndex;
    document.getElementById('edit-row-index').dataset.id = (editIndex >= 0 && (appData[currentTab] || [])[editIndex]) ? appData[currentTab][editIndex]._id : '';
    document.getElementById('row-modal-title').textContent = isEdit
        ? `Edit Data — ${config.sheetName}`
        : `Tambah Data Baru — ${config.sheetName}`;

    const existingRow = isEdit ? rows[editIndex] : {};

    // Next running number = highest existing No + 1
    const noKey = config.fields[0].key;
    const maxNo = rows.reduce((m, r) => Math.max(m, Number(r[noKey]) || 0), 0);
    const nextNo = Math.max(maxNo, rows.length) + 1;

    const fieldsContainer = document.getElementById('row-form-fields');
    fieldsContainer.innerHTML = config.fields.map(field => {
        let defaultVal = isEdit ? (existingRow[field.key] ?? '') : '';
        if (!isEdit && (field.key === 'No' || field.key === 'No.')) {
            defaultVal = nextNo;
        }
        if (!isEdit && field.type === 'date') {
            defaultVal = localDateStr(); // tanggal lokal (bukan UTC)
        }

        const reqAttr = field.required ? 'required' : '';
        const isWide = ['Issue', 'Corrective Action', 'REMARKS', 'Remarks', 'Jenis Attachment', 'Foto', 'Style'].includes(field.key);
        const wrapCls = isWide ? 'sm:col-span-2' : '';
        const reqStar = field.required ? '<span class="text-rose-500"> *</span>' : '';

        if (field.type === 'user') {
            // Otomatis = user yang sedang login. Saat edit, nama pembuat semula dipertahankan (kecuali kosong).
            const who = (currentUser && (currentUser.name || currentUser.username)) || '';
            const val = (isEdit && existingRow[field.key]) ? existingRow[field.key] : who;
            return `
                <div class="${wrapCls}">
                    <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(field.label)} <span class="font-normal text-slate-400">(otomatis)</span></label>
                    <input type="text" name="${escapeAttr(field.key)}" value="${escapeAttr(String(val))}" readonly tabindex="-1"
                           title="Diisi otomatis sesuai user yang sedang login"
                           class="w-full px-3 py-2 text-xs bg-slate-100 border border-slate-200 text-slate-600 rounded-lg cursor-not-allowed outline-none">
                </div>
            `;
        }

        if (field.type === 'line') {
            let optionsHtml = '';
            const known = lineCodes('ALL');
            if (defaultVal && !known.includes(defaultVal)) optionsHtml += `<option value="${escapeAttr(defaultVal)}" selected>${escapeHtml(defaultVal)}</option>`; // nilai lama dari sheet
            FACTORIES.forEach(f => {
                optionsHtml += `<optgroup label="${escapeAttr(f.name)}">`;
                lineCodes(f.code).forEach(code => {
                    const sel = (defaultVal === code || (!isEdit && selectedLine === code)) ? 'selected' : '';
                    optionsHtml += `<option value="${code}" ${sel}>${code}</option>`;
                });
                optionsHtml += '</optgroup>';
            });
            return `
                <div class="${wrapCls}">
                    <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(field.label)}${reqStar}</label>
                    <select name="${escapeAttr(field.key)}" ${reqAttr}
                            class="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
                        ${optionsHtml}
                    </select>
                </div>
            `;
        }

        if (field.type === 'select') {
            if (!isEdit && !defaultVal && field.defaultValue) defaultVal = field.defaultValue;
            const optList = (defaultVal && !field.options.includes(defaultVal)) ? [defaultVal, ...field.options] : field.options;
            const opts = optList.map(opt =>
                `<option value="${escapeAttr(opt)}" ${defaultVal === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
            ).join('');
            return `
                <div class="${wrapCls}">
                    <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(field.label)}${reqStar}</label>
                    <select name="${escapeAttr(field.key)}" ${reqAttr}
                            class="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
                        ${opts}
                    </select>
                </div>
            `;
        }

        if (field.key === 'No' || field.key === 'No.') {
            return `
                <div class="${wrapCls}">
                    <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(field.label)} <span class="font-normal text-slate-400">(otomatis)</span></label>
                    <input type="text" name="${escapeAttr(field.key)}" value="${escapeAttr(String(defaultVal))}" readonly tabindex="-1"
                           title="Nomor diisi otomatis oleh sistem"
                           class="w-full px-3 py-2 text-xs bg-slate-100 border border-slate-200 text-slate-500 rounded-lg cursor-not-allowed outline-none">
                </div>
            `;
        }

        const numAttr = field.type === 'number' ? 'min="0" step="any"' : '';
        return `
            <div class="${wrapCls}">
                <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(field.label)}${reqStar}</label>
                <input type="${field.type}" name="${escapeAttr(field.key)}" value="${escapeAttr(String(defaultVal))}" ${reqAttr} ${numAttr}
                       class="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
            </div>
        `;
    }).join('');

    bindAutoBalance();

    const modal = document.getElementById('row-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    refreshIcons();

    // Focus first editable field (skip the "No" field)
    const firstInput = fieldsContainer.querySelectorAll('input, select')[1];
    if (firstInput) setTimeout(() => firstInput.focus(), 50);
}

// Auto-calc Balance = QTY Per Delivery Date - Total Output ...
function bindAutoBalance() {
    if (currentTab !== 'balance_hangtag') return;
    const form = document.getElementById('row-form');
    const qtyEl = form.querySelector('[name="QTY Per Delivery Date"]');
    const outEl = form.querySelector('[name="Total Output"]');
    const balEl = form.querySelector('[name="Balance"]');
    if (!qtyEl || !outEl || !balEl) return;
    const recalc = () => {
        const bal = Math.max(0, (Number(qtyEl.value) || 0) - (Number(outEl.value) || 0));
        balEl.value = bal;
    };
    qtyEl.addEventListener('input', recalc);
    outEl.addEventListener('input', recalc);
}

function closeRowModal() {
    const modal = document.getElementById('row-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function saveRowForm(event) {
    event.preventDefault();
    const form = event.target;
    const formData = new FormData(form);
    const config = SHEET_CONFIG[currentTab];
    const sheetKey = currentTab;
    const editField = document.getElementById('edit-row-index');
    let editIndex = parseInt(editField.value, 10);
    if (editIndex >= 0) {
        // Data bisa bergeser karena sinkronisasi; cari baris lewat _id, bukan posisi
        editIndex = (appData[sheetKey] || []).findIndex(r => String(r._id) === String(editField.dataset.id));
        if (editIndex < 0) {
            closeRowModal();
            showToast('Baris ini sudah tidak ada (dihapus dari spreadsheet / aplikasi lain). Data dimuat ulang.');
            loadAppData(true, true);
            return;
        }
    }

    const newRow = {};
    config.fields.forEach(field => {
        const rawVal = formData.get(field.key);
        const val = rawVal === null ? '' : String(rawVal).trim();
        newRow[field.key] = field.type === 'number' ? (Number(val) || 0) : val;
    });

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Menyimpan...';

    try {
        if (!Array.isArray(appData[sheetKey])) appData[sheetKey] = [];
        if (editIndex >= 0) {
            const id = appData[sheetKey][editIndex]._id;
            const json = await api('/api/rows?id=' + encodeURIComponent(id), {
                method: 'PUT',
                body: JSON.stringify({ sheet_key: sheetKey, row: newRow })
            });
            appData[sheetKey][editIndex] = json.row;
            showToast('Baris data berhasil diperbarui.');
            notifySheetResult(json.sheet);
        } else {
            const json = await api('/api/rows', {
                method: 'POST',
                body: JSON.stringify({ sheet_key: sheetKey, row: newRow })
            });
            appData[sheetKey].push(json.row);
            showToast('Baris data baru berhasil ditambahkan.');
            notifySheetResult(json.sheet);
        }
        touchLastUpdated();
        closeRowModal();
        renderAll();
    } catch (e) {
        console.error(e);
        showToast('Gagal menyimpan: ' + e.message);
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Simpan Data';
    }
}

async function deleteRow(index) {
    if (index < 0 || !appData[currentTab]) return;
    if (!confirm('Hapus baris data ini?')) return;
    const id = appData[currentTab][index]._id;
    try {
        const json = await api('/api/rows?id=' + encodeURIComponent(id), { method: 'DELETE' });
        const pos = appData[currentTab].findIndex(r => String(r._id) === String(id));
        if (pos >= 0) appData[currentTab].splice(pos, 1);
        touchLastUpdated();
        renderAll();
        showToast('Baris data telah dihapus.');
        notifySheetResult(json.sheet);
        loadAppData(true, true); // ambil nomor yang sudah dirapikan server
    } catch (e) {
        console.error(e);
        showToast('Gagal menghapus: ' + e.message);
    }
}

// 9b. STATUS TRACKING (3D Attachment)
const STATUS_STYLE = {
    'Waiting Approval': { chip: 'bg-amber-50 text-amber-700 border border-amber-200',   on: 'bg-amber-500 text-white',   dot: 'bg-amber-500' },
    'In Progress':      { chip: 'bg-blue-50 text-blue-700 border border-blue-200',      on: 'bg-blue-600 text-white',    dot: 'bg-blue-600' },
    'Done':             { chip: 'bg-emerald-50 text-emerald-700 border border-emerald-200', on: 'bg-emerald-600 text-white', dot: 'bg-emerald-600' }
};
const statusBusy = new Set();

function statusOf(row) {
    return ATTACHMENT_STATUSES.includes(row['Status']) ? row['Status'] : ATTACHMENT_STATUSES[0];
}

function formatDateTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '-';
    return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderStatusControl(row) {
    const cur = statusOf(row);
    const id = Number(row._id);
    const buttons = ATTACHMENT_STATUSES.map(st => {
        const active = st === cur;
        const cls = active ? STATUS_STYLE[st].on : 'bg-white text-slate-500 hover:bg-slate-100';
        return `<button type="button" ${active ? 'aria-pressed="true"' : ''} onclick="setStatus(${id}, '${st}')"
                    class="px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition ${cls}">${st}</button>`;
    }).join('');
    const meta = row._statusAt
        ? `<div class="mt-1 text-[10px] text-slate-400 whitespace-nowrap">Diupdate ${escapeHtml(formatDateTime(row._statusAt))}${row._statusBy ? ' oleh ' + escapeHtml(row._statusBy) : ''}</div>`
        : '';
    return `<div><div class="inline-flex rounded-lg border border-slate-200 overflow-hidden divide-x divide-slate-200">${buttons}</div>${meta}</div>`;
}

async function setStatus(id, to) {
    const row = (appData['3d_attachment'] || []).find(r => Number(r._id) === Number(id));
    if (!row || statusBusy.has(id) || statusOf(row) === to) return;
    statusBusy.add(id);
    try {
        const json = await api('/api/status', { method: 'POST', body: JSON.stringify({ id, to }) });
        const idx = appData['3d_attachment'].findIndex(r => Number(r._id) === Number(id));
        if (idx >= 0) appData['3d_attachment'][idx] = json.row;
        touchLastUpdated();
        renderAll();
        showToast(`Status diubah menjadi "${to}".`);
        notifySheetResult(json.sheet);
    } catch (e) {
        console.error(e);
        showToast('Gagal mengubah status: ' + e.message);
    } finally {
        statusBusy.delete(id);
    }
}

async function openStatusHistory(id) {
    const row = (appData['3d_attachment'] || []).find(r => Number(r._id) === Number(id));
    const modal = document.getElementById('status-modal');
    document.getElementById('status-modal-sub').textContent = row
        ? `${row['Line'] || ''} · ${row['Jenis Attachment'] || ''}`
        : '';
    const body = document.getElementById('status-modal-body');
    body.innerHTML = '<p class="text-xs text-slate-400 text-center py-6">Memuat riwayat...</p>';
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    try {
        const json = await api('/api/status?id=' + encodeURIComponent(id));
        if (!json.logs.length) {
            body.innerHTML = '<p class="text-xs text-slate-400 text-center py-6">Belum ada riwayat perubahan status.</p>';
            return;
        }
        body.innerHTML = '<ol class="relative border-l-2 border-slate-200 ml-2 space-y-5">' + json.logs.map(l => {
            const st = STATUS_STYLE[l.to_status] || STATUS_STYLE['Waiting Approval'];
            const change = l.from_status
                ? `<span class="text-slate-400">${escapeHtml(l.from_status)}</span> <span class="text-slate-400">→</span> <strong>${escapeHtml(l.to_status)}</strong>`
                : `Dibuat dengan status <strong>${escapeHtml(l.to_status)}</strong>`;
            return `<li class="pl-5 relative">
                <span class="absolute -left-[7px] top-1 w-3 h-3 rounded-full ring-2 ring-white ${st.dot}"></span>
                <div class="text-xs text-slate-800">${change}</div>
                <div class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(formatDateTime(l.changed_at))} · oleh ${escapeHtml(l.changed_by)}</div>
            </li>`;
        }).join('') + '</ol>';
    } catch (e) {
        body.innerHTML = `<p class="text-xs text-rose-600 text-center py-6">Gagal memuat riwayat: ${escapeHtml(e.message)}</p>`;
    }
}

function closeStatusModal() {
    const modal = document.getElementById('status-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

// 10. CSV EXPORT
function exportCurrentCSV() {
    const targetKey = currentTab === 'overview' ? 'balance_hangtag' : currentTab;
    const config = SHEET_CONFIG[targetKey];
    const rows = getSortedRows(targetKey);

    if (rows.length === 0) {
        showToast('Tidak ada data untuk diekspor.');
        return;
    }

    const csvLines = [];
    csvLines.push(config.columns.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','));

    rows.forEach(row => {
        const line = config.columns.map(col => {
            const val = row[col] !== undefined && row[col] !== null ? String(row[col]) : '';
            return `"${val.replace(/"/g, '""')}"`;
        }).join(',');
        csvLines.push(line);
    });

    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `HOGA_B_${config.sheetName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(`Berhasil mengunduh CSV (${config.sheetName}).`);
}

// 11. CONNECTION STATUS BADGE
function updateConnectionBadge(isConnected) {
    const badge = document.getElementById('connection-status-badge');
    if (isConnected) {
        badge.className = 'sidebar-footer-info flex items-center gap-2 px-3 py-2 text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 rounded-xl';
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span><span class="truncate">Terhubung ke Supabase</span>`;
    } else {
        badge.className = 'sidebar-footer-info flex items-center gap-2 px-3 py-2 text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-400/25 rounded-xl';
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-400 shrink-0"></span><span class="truncate">Database Tidak Terhubung</span>`;
    }
}

// 12. PHOTO PREVIEW MODAL
function openPhotoModal(imgUrl, caption) {
    const modal = document.getElementById('photo-modal');
    const img = document.getElementById('photo-modal-img');
    img.src = imgUrl;
    img.onerror = function() {
        this.onerror = null;
        this.src = 'https://placehold.co/600x400/0f172a/94a3b8?text=Dokumentasi+Attachment';
    };
    document.getElementById('photo-modal-caption').textContent = caption;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closePhotoModal() {
    const modal = document.getElementById('photo-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

// Close modals with Escape
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeRowModal();
        closePhotoModal();
    }
});

// 13. UTILITIES & TOAST
function showToast(msg) {
    const toast = document.getElementById('toast');
    document.getElementById('toast-message').textContent = msg;
    toast.classList.remove('translate-y-20', 'opacity-0');
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => {
        toast.classList.add('translate-y-20', 'opacity-0');
    }, 3200);
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function escapeAttr(str) {
    return String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}
