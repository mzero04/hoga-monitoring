// Sesi pengguna, ganti password, dan (khusus admin) kelola user.
// Dipakai bersama app.js; api() dan showToast() didefinisikan di app.js.

let currentUser = null;

/* ---------------- Logout otomatis saat tidak ada aktivitas ---------------- */
// Ubah angka ini untuk mengatur batas tidak aktif (menit). Isi 0 untuk mematikan fitur.
const IDLE_LOGOUT_MINUTES = 30;
const IDLE_KEY = 'hoga_last_active';

function getLastActive() {
    try { return Number(localStorage.getItem(IDLE_KEY)) || 0; } catch (e) { return 0; }
}
function markActive() {
    try { localStorage.setItem(IDLE_KEY, String(Date.now())); } catch (e) { /* abaikan */ }
}

function startIdleWatch() {
    if (!IDLE_LOGOUT_MINUTES) return;
    const limit = IDLE_LOGOUT_MINUTES * 60 * 1000;
    const last = getLastActive();
    if (last && Date.now() - last > limit) { idleLogout(); return; } // tab dibuka lagi setelah lama
    markActive();

    let lastWrite = 0, lastBeat = Date.now();
    const onActivity = () => {
        const now = Date.now();
        if (now - lastWrite < 5000) return; // batasi tulis storage tiap 5 detik
        lastWrite = now;
        markActive();
        // Beri tahu server bahwa user masih aktif (memperpanjang sesi di server)
        if (now - lastBeat > 5 * 60 * 1000) {
            lastBeat = now;
            api('/api/auth').catch(() => {});
        }
    };
    ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'].forEach(ev =>
        window.addEventListener(ev, onActivity, { passive: true, capture: true }));

    const check = () => {
        if (Date.now() - getLastActive() > limit) idleLogout();
    };
    setInterval(check, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

async function idleLogout() {
    try { localStorage.removeItem(IDLE_KEY); } catch (e) { /* abaikan */ }
    try { await api('/api/auth?action=logout', { method: 'POST' }); } catch (e) { /* tetap keluar */ }
    location.href = '/login?idle=1';
}

async function loadCurrentUser() {
    try {
        const json = await api('/api/auth');
        currentUser = json.user;
    } catch (e) {
        // 401 sudah dialihkan ke /login oleh api(). Error lain (mis. server belum dikonfigurasi) tetap tampilkan halaman.
        if (!/^\/login/.test(location.pathname) && /Silakan login|Sesi berakhir/.test(e.message)) return false;
        console.error(e);
        document.body.style.visibility = 'visible';
        return true;
    }
    document.body.style.visibility = 'visible';
    renderUserBox();
    startIdleWatch();
    return true;
}

function renderUserBox() {
    if (!currentUser) return;
    const isAdmin = currentUser.role === 'admin';
    document.getElementById('user-avatar').textContent = (currentUser.name || currentUser.username).charAt(0).toUpperCase();
    document.getElementById('user-name').textContent = currentUser.name || currentUser.username;
    document.getElementById('user-role').textContent = isAdmin ? 'Admin' : 'User';
    document.getElementById('manage-users-btn').classList.toggle('hidden', !isAdmin);
    const resetBtn = document.getElementById('reset-demo-btn');
    if (resetBtn) resetBtn.classList.toggle('hidden', !isAdmin);
}

async function logout() {
    try { localStorage.removeItem(IDLE_KEY); } catch (e) { /* abaikan */ }
    try { await api('/api/auth?action=logout', { method: 'POST' }); } catch (e) { /* tetap keluar */ }
    location.href = '/login';
}

/* ---------------- Ganti password ---------------- */

function openPasswordModal() {
    document.getElementById('password-form').reset();
    document.getElementById('password-error').classList.add('hidden');
    const m = document.getElementById('password-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
    setTimeout(() => document.getElementById('pw-current').focus(), 50);
}

function closePasswordModal() {
    const m = document.getElementById('password-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
}

async function submitPassword(event) {
    event.preventDefault();
    const err = document.getElementById('password-error');
    err.classList.add('hidden');
    const current = document.getElementById('pw-current').value;
    const next = document.getElementById('pw-new').value;
    if (next !== document.getElementById('pw-confirm').value) {
        err.textContent = 'Konfirmasi password baru tidak sama.';
        err.classList.remove('hidden');
        return;
    }
    const btn = event.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
        await api('/api/auth?action=password', { method: 'POST', body: JSON.stringify({ current, next }) });
        closePasswordModal();
        showToast('Password berhasil diganti.');
    } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
    } finally {
        btn.disabled = false;
    }
}

/* ---------------- Kelola user (admin) ---------------- */

let usersCache = [];

async function openUsersModal() {
    const m = document.getElementById('users-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
    document.getElementById('user-form').reset();
    document.getElementById('user-form-error').classList.add('hidden');
    await refreshUsers();
}

function closeUsersModal() {
    const m = document.getElementById('users-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
}

async function refreshUsers() {
    const body = document.getElementById('users-table-body');
    try {
        const json = await api('/api/users');
        usersCache = json.users;
        renderUsersTable();
    } catch (e) {
        body.innerHTML = `<tr><td colspan="5" class="px-3 py-6 text-center text-xs text-rose-600">Gagal memuat user: ${escapeHtml(e.message)}</td></tr>`;
    }
}

function renderUsersTable() {
    const body = document.getElementById('users-table-body');
    body.innerHTML = usersCache.map(u => {
        const isMe = currentUser && u.id === currentUser.id;
        const roleBadge = u.role === 'admin'
            ? 'bg-purple-50 text-purple-700 border-purple-200'
            : 'bg-slate-100 text-slate-600 border-slate-200';
        const stateBadge = u.active
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-rose-50 text-rose-700 border-rose-200';
        const last = u.last_login_at ? formatDateTime(u.last_login_at) : 'Belum pernah';
        const btn = 'p-1.5 rounded-lg transition text-slate-500';
        return `<tr class="hover:bg-slate-50">
            <td class="px-3 py-2.5">
                <div class="text-xs font-bold text-slate-800">${escapeHtml(u.name || u.username)}${isMe ? ' <span class="text-[10px] font-semibold text-blue-600">(Anda)</span>' : ''}</div>
                <div class="text-[11px] text-slate-500">@${escapeHtml(u.username)}</div>
            </td>
            <td class="px-3 py-2.5"><span class="px-2 py-0.5 text-[10px] font-bold border rounded-full ${roleBadge}">${u.role === 'admin' ? 'Admin' : 'User'}</span></td>
            <td class="px-3 py-2.5"><span class="px-2 py-0.5 text-[10px] font-bold border rounded-full ${stateBadge}">${u.active ? 'Aktif' : 'Nonaktif'}</span></td>
            <td class="px-3 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">${escapeHtml(last)}</td>
            <td class="px-3 py-2.5 text-right whitespace-nowrap">
                <button onclick="resetUserPassword(${u.id})" title="Reset password" class="${btn} hover:text-blue-600 hover:bg-blue-50"><i data-lucide="key-round" class="w-3.5 h-3.5"></i></button>
                <button onclick="toggleUserRole(${u.id})" ${isMe ? 'disabled' : ''} title="${u.role === 'admin' ? 'Jadikan User biasa' : 'Jadikan Admin'}" class="${btn} hover:text-purple-600 hover:bg-purple-50 disabled:opacity-30 disabled:cursor-not-allowed"><i data-lucide="shield" class="w-3.5 h-3.5"></i></button>
                <button onclick="toggleUserActive(${u.id})" ${isMe ? 'disabled' : ''} title="${u.active ? 'Nonaktifkan' : 'Aktifkan'}" class="${btn} hover:text-amber-600 hover:bg-amber-50 disabled:opacity-30 disabled:cursor-not-allowed"><i data-lucide="${u.active ? 'user-x' : 'user-check'}" class="w-3.5 h-3.5"></i></button>
                <button onclick="deleteUser(${u.id})" ${isMe ? 'disabled' : ''} title="Hapus user" class="${btn} hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 disabled:cursor-not-allowed"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
            </td>
        </tr>`;
    }).join('') || '<tr><td colspan="5" class="px-3 py-6 text-center text-xs text-slate-400">Belum ada user.</td></tr>';
    lucide.createIcons();
}

async function submitUserForm(event) {
    event.preventDefault();
    const form = event.target;
    const err = document.getElementById('user-form-error');
    err.classList.add('hidden');
    const fd = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
        await api('/api/users', {
            method: 'POST',
            body: JSON.stringify({
                name: fd.get('name'), username: fd.get('username'),
                password: fd.get('password'), role: fd.get('role')
            })
        });
        form.reset();
        showToast('User baru berhasil ditambahkan.');
        await refreshUsers();
    } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
    } finally {
        btn.disabled = false;
    }
}

async function updateUser(id, patch, okMsg) {
    try {
        await api('/api/users?id=' + id, { method: 'PUT', body: JSON.stringify(patch) });
        showToast(okMsg);
        await refreshUsers();
    } catch (e) {
        showToast('Gagal: ' + e.message);
    }
}

function userById(id) { return usersCache.find(u => u.id === id); }

function toggleUserActive(id) {
    const u = userById(id);
    if (!u) return;
    const to = !u.active;
    if (!confirm(`${to ? 'Aktifkan' : 'Nonaktifkan'} user "${u.username}"?${to ? '' : '\nUser akan langsung keluar dari aplikasi.'}`)) return;
    updateUser(id, { active: to }, `User ${to ? 'diaktifkan' : 'dinonaktifkan'}.`);
}

function toggleUserRole(id) {
    const u = userById(id);
    if (!u) return;
    const to = u.role === 'admin' ? 'user' : 'admin';
    if (!confirm(`Ubah role "${u.username}" menjadi ${to === 'admin' ? 'Admin' : 'User biasa'}?`)) return;
    updateUser(id, { role: to }, 'Role berhasil diubah.');
}

function resetUserPassword(id) {
    const u = userById(id);
    if (!u) return;
    const pw = prompt(`Password baru untuk "${u.username}" (minimal 8 karakter).\nUser akan keluar dari semua perangkat dan harus login dengan password ini:`);
    if (pw === null) return;
    updateUser(id, { password: pw }, 'Password berhasil direset.');
}

async function deleteUser(id) {
    const u = userById(id);
    if (!u || !confirm(`Hapus user "${u.username}" secara permanen?`)) return;
    try {
        await api('/api/users?id=' + id, { method: 'DELETE' });
        showToast('User dihapus.');
        await refreshUsers();
    } catch (e) {
        showToast('Gagal: ' + e.message);
    }
}
