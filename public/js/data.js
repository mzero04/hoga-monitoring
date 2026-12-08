// Skema 5 sheet + data contoh awal (dipakai tombol "Muat Data Contoh")
// Pilihan tetap (dipakai form, tampilan, dan harus sama dengan api/_status.js)
const ATTACHMENT_STATUSES = ['Waiting Approval', 'In Progress', 'Done'];
const PROGRESS_STATUSES = ['Done', 'In Progress', 'Pending', 'Not Started', 'N/A']; // Pre-layout / PP Approval / Overline Status
const CHIEF_SAMPLE_OPTIONS = ['O', 'X'];                                          // Chief Sample Status

// Pabrik & jumlah line per pabrik. Ubah di sini bila ada pabrik baru atau jumlah line berubah.
// Kode line = huruf pabrik + nomor 2 digit, mis. A01..A32, B01..B32, D01..D08.
const FACTORIES = [
    { code: 'B', name: 'Factory B', lines: 32 }
];
function lineCodes(factoryCode) {
    const out = [];
    FACTORIES.filter(f => !factoryCode || factoryCode === 'ALL' || f.code === factoryCode).forEach(f => {
        for (let i = 1; i <= f.lines; i++) out.push(f.code + (i < 10 ? '0' + i : i));
    });
    return out;
}
const MODULE_OPTIONS = ['Part', 'Lining', 'Hood', 'Front', 'Backsleeve', 'Join', 'Assembly'];

// 1. SCHEMA DEFINITION FOR ALL 5 SHEETS
        const LEGACY_SHEET_CONFIG = {
            '3d_attachment': {
                sheetName: '3D Attachment',
                title: '3D Attachment Requests',
                subtitle: 'Daftar permintaan pembuatan & pencetakan 3D Attachment per Line produksi',
                icon: 'box',
                color: 'purple',
                dateField: 'Tanggal', // kolom tanggal yang dipakai filter tanggal global
                columns: ['No', 'Tanggal', 'Line', 'Request By', 'Jenis Attachment', 'Qty', 'Status'],
                fields: [
                    { key: 'No', label: 'No', type: 'number', required: true },
                    { key: 'Tanggal', label: 'Tanggal', type: 'date', required: true },
                    { key: 'Line', label: 'Line', type: 'line', required: true },
                    { key: 'Request By', label: 'Request By', type: 'user', required: true },
                    { key: 'Jenis Attachment', label: 'Jenis Attachment', type: 'text', required: true },
                    { key: 'Qty', label: 'Qty (Pcs)', type: 'number', required: true },
                    { key: 'Status', label: 'Status', type: 'select', options: ATTACHMENT_STATUSES, required: true }
                ]
            },
            'attachment_monitoring': {
                sheetName: 'Attachment Monitoring',
                title: 'Attachment Monitoring & Evaluation',
                subtitle: 'Evaluasi pemasangan attachment di line: perbandingan Pre-layout vs Actual & Opini Teknisi',
                icon: 'wrench',
                color: 'cyan',
                dateField: 'Tanggal',
                columns: ['No', 'Tanggal', 'Line', 'Module', 'Nama OP', 'Proses', 'Foto', 'Standar', 'Pre-layout', 'Actual', 'Opini Technisi', 'REMARKS'],
                fields: [
                    { key: 'No', label: 'No', type: 'number', required: true },
                    { key: 'Tanggal', label: 'Tanggal', type: 'date', required: true },
                    { key: 'Line', label: 'Line', type: 'line', required: true },
                    { key: 'Module', label: 'Module', type: 'select', options: MODULE_OPTIONS, required: true },
                    { key: 'Nama OP', label: 'Nama OP', type: 'text', required: true },
                    { key: 'Proses', label: 'Proses', type: 'text', required: true },
                    { key: 'Foto', label: 'URL / Label Foto', type: 'text', required: false },
                    { key: 'Standar', label: 'Standar (Target/Jam)', type: 'text', required: true },
                    { key: 'Pre-layout', label: 'Pre-layout', type: 'text', required: true },
                    { key: 'Actual', label: 'Actual', type: 'text', required: true },
                    { key: 'Opini Technisi', label: 'Opini Technisi', type: 'select', options: ['OK / Approved', 'Perlu Adjustment', 'Modifikasi Guide', 'Pending Trial'], required: true },
                    { key: 'REMARKS', label: 'REMARKS', type: 'text', required: false }
                ]
            },
            'balance_hangtag': {
                sheetName: 'Balance Hangtag',
                title: 'Balance Hangtag & Delivery Tracking',
                subtitle: 'Monitoring Order QTY, Output Harian, Sisa Balance Hangtag & Estimasi Finish per PO',
                icon: 'tag',
                color: 'emerald',
                dateField: 'Tanggal', // ganti ke 'Delivery Date' bila filter ingin berdasarkan tanggal pengiriman
                columns: ['No.', 'Tanggal', 'Line', 'Buyer', 'Style', 'File Number', 'PO#', 'Order QTY', 'Prod QTY', 'Delivery Date', 'QTY Per Delivery Date', 'Total Output', 'Balance', 'Estimasi Finish', 'Remarks'],
                fields: [
                    { key: 'No.', label: 'No.', type: 'number', required: true },
                    { key: 'Tanggal', label: 'Tanggal', type: 'date', required: true },
                    { key: 'Line', label: 'Line', type: 'line', required: true },
                    { key: 'Buyer', label: 'Buyer', type: 'text', required: true },
                    { key: 'Style', label: 'Style', type: 'text', required: true },
                    { key: 'File Number', label: 'File Number', type: 'text', required: true },
                    { key: 'PO#', label: 'PO#', type: 'text', required: true },
                    { key: 'Order QTY', label: 'Order QTY', type: 'number', required: true },
                    { key: 'Prod QTY', label: 'Prod QTY', type: 'number', required: true },
                    { key: 'Delivery Date', label: 'Delivery Date', type: 'date', required: true },
                    { key: 'QTY Per Delivery Date', label: 'QTY Per Delivery Date', type: 'number', required: true },
                    { key: 'Total Output', label: 'Total Output', type: 'number', required: true },
                    { key: 'Balance', label: 'Balance (Sisa)', type: 'number', required: true },
                    { key: 'Estimasi Finish', label: 'Estimasi Finish', type: 'date', required: true },
                    { key: 'Remarks', label: 'Remarks', type: 'text', required: false }
                ]
            },
            'line_balancing': {
                sheetName: 'Line Balancing Monitoring',
                navLabel: 'Line Balancing', // teks di menu sidebar
                title: 'Line Balancing Monitoring',
                subtitle: 'Identifikasi bottleneck operator, output per module, issue lapangan & corrective action',
                icon: 'git-merge',
                color: 'amber',
                dateField: 'Tanggal',
                columns: ['No', 'Tanggal', 'Line', 'Style', 'Module', 'NIK', 'Nama', 'Process', 'Output Module', 'Issue', 'Corrective Action'],
                fields: [
                    { key: 'No', label: 'No', type: 'number', required: true },
                    { key: 'Tanggal', label: 'Tanggal', type: 'date', required: true },
                    { key: 'Line', label: 'Line', type: 'line', required: true },
                    { key: 'Style', label: 'Style', type: 'text', required: true },
                    { key: 'Module', label: 'Module', type: 'select', options: MODULE_OPTIONS, required: true },
                    { key: 'NIK', label: 'NIK', type: 'text', required: true },
                    { key: 'Nama', label: 'Nama Operator', type: 'text', required: true },
                    { key: 'Process', label: 'Process', type: 'text', required: true },
                    { key: 'Output Module', label: 'Output Module (Pcs/Jam)', type: 'number', required: true },
                    { key: 'Issue', label: 'Issue / Bottleneck', type: 'text', required: true },
                    { key: 'Corrective Action', label: 'Corrective Action', type: 'text', required: true }
                ]
            },
            'defect_monitoring': {
                sheetName: 'Defect Monitoring',
                title: 'Defect Monitoring (QC In-Line)',
                subtitle: 'Catatan temuan defect harian per Line, Style, Operator & Proses untuk tindakan preventif',
                icon: 'alert-triangle',
                color: 'rose',
                dateField: 'Tanggal',
                columns: ['No.', 'Tanggal', 'Line', 'Buyer', 'Style', 'NIK', 'Nama Operator', 'Proses', 'Defect', 'Jumlah Defect'],
                fields: [
                    { key: 'No.', label: 'No.', type: 'number', required: true },
                    { key: 'Tanggal', label: 'Tanggal', type: 'date', required: true },
                    { key: 'Line', label: 'Line', type: 'line', required: true },
                    { key: 'Buyer', label: 'Buyer', type: 'text', required: true },
                    { key: 'Style', label: 'Style', type: 'text', required: true },
                    { key: 'NIK', label: 'NIK', type: 'text', required: true },
                    { key: 'Nama Operator', label: 'Nama Operator', type: 'text', required: true },
                    { key: 'Proses', label: 'Proses', type: 'text', required: true },
                    { key: 'Defect', label: 'Jenis Defect', type: 'text', required: true },
                    { key: 'Jumlah Defect', label: 'Jumlah Defect', type: 'number', required: true }
                ]
            }
        };

        // Konfigurasi aktif. Awalnya = 5 sheet bawaan; setelah /api/rows dimuat, diganti mengikuti tab Google Spreadsheet
        // (lihat applySheetConfigs di app.js). Sheet baru dibangun otomatis oleh buildSheetConfig.
        let SHEET_CONFIG = Object.assign({}, LEGACY_SHEET_CONFIG);

        const SHEET_COLORS = ['blue', 'violet', 'teal', 'orange', 'pink', 'lime', 'sky', 'fuchsia'];
        const SHEET_ICONS = ['table-2', 'clipboard-list', 'layers', 'bar-chart-3', 'file-text', 'package', 'scissors', 'factory'];

        // ====================================================================================
        // PENGATURAN KOLOM OTOMATIS  (ubah di sini bila judul kolom di spreadsheet berbeda)
        // Pencocokan memakai judul kolom, tidak peka huruf besar/kecil. Spasi, "_" dan "-" dianggap sama.
        // Boleh diikuti keterangan dalam kurung, mis. "Request By (IE / SPV)".
        //
        // 1) KOLOM_USER   : diisi otomatis nama user yang login, tidak bisa diketik.
        //    Tambahkan nama lain bila perlu, mis. 'pic' atau 'dibuat oleh'.
        // 2) KOLOM_STATUS : dropdown Done / In Progress / Pending / Not Started / N/A
        // 3) KOLOM_CHIEF  : dropdown O / X
        // PENTING: daftar KOLOM_USER juga ada di api/_sheets.js (USER_COLUMN_NAMES) -> samakan keduanya.
        // ====================================================================================
        const KOLOM_USER = ['engineering', 'engineer', 'request by', 'requested by', 'requester', 'requestor'];
        const KOLOM_STATUS = ['pre-layout status', 'pp approval status', 'overline status'];
        const KOLOM_CHIEF = ['chief sample status'];

        const normCol = (s) => String(s).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[\s_-]+/g, ' ').trim();
        const inCols = (list, key) => list.map(normCol).includes(normCol(key));
        const USER_COL_RE = { test: (k) => inCols(KOLOM_USER, k) };
        const PROGRESS_COL_RE = { test: (k) => inCols(KOLOM_STATUS, k) };
        const CHIEF_COL_RE = { test: (k) => inCols(KOLOM_CHIEF, k) };

        function refineField(f) {
            const k = String(f.key);
            if (USER_COL_RE.test(k)) return Object.assign({}, f, { type: 'user' });
            if (PROGRESS_COL_RE.test(k)) return Object.assign({}, f, { type: 'select', options: PROGRESS_STATUSES, defaultValue: 'Not Started', badge: 'progress' });
            if (CHIEF_COL_RE.test(k)) return Object.assign({}, f, { type: 'select', options: CHIEF_SAMPLE_OPTIONS, defaultValue: 'X', badge: 'chief' });
            return f;
        }

        // Tebak tipe isian dari nama kolom (judul kolom di spreadsheet)
        function inferField(col) {
            const label = String(col);
            if (/^no\.?$/i.test(label.trim())) return { key: label, label, type: 'number', required: false };
            if (/^line$/i.test(label.trim())) return { key: label, label, type: 'line', required: false };
            if (/^module$/i.test(label.trim())) return { key: label, label, type: 'select', options: MODULE_OPTIONS, required: false };
            if (/tanggal|date|tgl/i.test(label)) return { key: label, label, type: 'date', required: false };
            return { key: label, label, type: 'text', required: false };
        }

        // cfg = { sheet_key, title, columns[], position } dari server
        function buildSheetConfig(cfg, index) {
            const legacy = LEGACY_SHEET_CONFIG[cfg.sheet_key];
            const cols = Array.isArray(cfg.columns) ? cfg.columns : [];
            if (legacy) {
                // Sheet bawaan: pertahankan tampilan & isian khusus; kolom tambahan dari spreadsheet ikut ditambahkan
                const extra = cols.filter(c => !legacy.columns.includes(c));
                if (!extra.length) return Object.assign({}, legacy, { fields: legacy.fields.map(refineField) });
                return Object.assign({}, legacy, {
                    columns: legacy.columns.concat(extra),
                    fields: legacy.fields.concat(extra.map(inferField)).map(refineField)
                });
            }
            const fields = cols.map(inferField).map(refineField);
            const dateCol = fields.find(f => f.type === 'date');
            return {
                sheetName: cfg.title,
                title: cfg.title,
                subtitle: 'Sheet dari Google Spreadsheet (tab "' + cfg.title + '")',
                icon: SHEET_ICONS[index % SHEET_ICONS.length],
                color: SHEET_COLORS[index % SHEET_COLORS.length],
                dateField: dateCol ? dateCol.key : null, // null = sheet tanpa kolom tanggal, tidak ikut filter tanggal
                columns: cols.slice(),
                fields
            };
        }

        // 2. REALISTIC INITIAL SAMPLE DATA (HOGA B GARMENT MANUFACTURING)
        const DEFAULT_DATA = {
            '3d_attachment': [
                { 'No': 1, 'Line': 'B12', 'Request By': 'Rizky (IE)', 'Jenis Attachment': 'Folder Hemming Bottom 1/2" Swing', 'Qty': 4, 'Status': 'Done' },
                { 'No': 2, 'Line': 'B18', 'Request By': 'Deni (Mekanik)', 'Jenis Attachment': 'Guide Zipper Concealed Left/Right', 'Qty': 6, 'Status': 'In Progress' },
                { 'No': 3, 'Line': 'B23', 'Request By': 'Sari (SPV B23)', 'Jenis Attachment': 'Binder Necktape 3/8" Double Fold', 'Qty': 3, 'Status': 'Waiting Approval' },
                { 'No': 4, 'Line': 'B32', 'Request By': 'Hendra (IE)', 'Jenis Attachment': 'Stopper Pocket Welt Template', 'Qty': 5, 'Status': 'Waiting Approval' },
                { 'No': 5, 'Line': 'B08', 'Request By': 'Nadia (IE)', 'Jenis Attachment': 'Gauge Presser Foot Topstitch Collar', 'Qty': 4, 'Status': 'In Progress' },
                { 'No': 6, 'Line': 'B15', 'Request By': 'Agus (SPV B15)', 'Jenis Attachment': 'Elastic Metering Guide Waistband', 'Qty': 2, 'Status': 'Done' }
            ],
            'attachment_monitoring': [
                { 'No': 1, 'Line': 'B12', 'Module': 'Hood', 'Nama OP': 'Siti Aminah', 'Proses': 'Hemming Bottom', 'Foto': 'https://placehold.co/600x400/1e293b/38bdf8?text=3D+Folder+Hemming+B12', 'Standar': '85 pcs/jam', 'Pre-layout': '62 pcs/jam', 'Actual': '88 pcs/jam', 'Opini Technisi': 'OK / Approved', 'REMARKS': 'Hasil lipatan rata, efisiensi naik +41%' },
                { 'No': 2, 'Line': 'B18', 'Module': 'Join', 'Nama OP': 'Rina Marlina', 'Proses': 'Zipper Attach', 'Foto': 'https://placehold.co/600x400/1e293b/34d399?text=Zipper+Guide+B18', 'Standar': '60 pcs/jam', 'Pre-layout': '44 pcs/jam', 'Actual': '61 pcs/jam', 'Opini Technisi': 'OK / Approved', 'REMARKS': 'Posisi gigi zipper presisi tanpa puckering' },
                { 'No': 3, 'Line': 'B23', 'Module': 'Front', 'Nama OP': 'Dewi Sartika', 'Proses': 'Collar Attach', 'Foto': 'https://placehold.co/600x400/1e293b/fbbf24?text=Binder+Collar+B23', 'Standar': '75 pcs/jam', 'Pre-layout': '55 pcs/jam', 'Actual': '68 pcs/jam', 'Opini Technisi': 'Perlu Adjustment', 'REMARKS': 'Tegangan feed dog perlu dikurangi 10%' },
                { 'No': 4, 'Line': 'B32', 'Module': 'Assembly', 'Nama OP': 'Yuniarti', 'Proses': 'Welt Pocket', 'Foto': 'https://placehold.co/600x400/1e293b/a78bfa?text=Pocket+Template+B32', 'Standar': '50 pcs/jam', 'Pre-layout': '36 pcs/jam', 'Actual': '52 pcs/jam', 'Opini Technisi': 'OK / Approved', 'REMARKS': 'Template 3D mempercepat marking sudut' },
                { 'No': 5, 'Line': 'B08', 'Module': 'Backsleeve', 'Nama OP': 'Lilis Suryani', 'Proses': 'Topstitch Shoulder', 'Foto': 'https://placehold.co/600x400/1e293b/f43f5e?text=Gauge+Foot+B08', 'Standar': '95 pcs/jam', 'Pre-layout': '78 pcs/jam', 'Actual': '84 pcs/jam', 'Opini Technisi': 'Modifikasi Guide', 'REMARKS': 'Revisi lebar bibir guide 1mm untuk kain fleece' }
            ],
            'balance_hangtag': [
                { 'No.': 1, 'Line': 'B12', 'Buyer': 'UNIQLO', 'Style': 'UQ-465210 AIRism Tee', 'File Number': 'FN-26-0812', 'PO#': 'PO-884120', 'Order QTY': 4500, 'Prod QTY': 4550, 'Delivery Date': '2026-12-02', 'QTY Per Delivery Date': 4500, 'Total Output': 4120, 'Balance': 380, 'Estimasi Finish': '2026-11-29', 'Remarks': 'On Track - Overtime 1 jam/hari' },
                { 'No.': 2, 'Line': 'B18', 'Buyer': 'ADIDAS', 'Style': 'AD-9921 Techfit Jacket', 'File Number': 'FN-26-0845', 'PO#': 'PO-773190', 'Order QTY': 3200, 'Prod QTY': 3240, 'Delivery Date': '2026-11-30', 'QTY Per Delivery Date': 3200, 'Total Output': 2450, 'Balance': 750, 'Estimasi Finish': '2026-12-01', 'Remarks': 'Shortage - Tambah 2 OP di proses Zipper' },
                { 'No.': 3, 'Line': 'B23', 'Buyer': 'H&M', 'Style': 'HM-30291 Relaxed Hoodie', 'File Number': 'FN-26-0871', 'PO#': 'PO-559012', 'Order QTY': 5000, 'Prod QTY': 5050, 'Delivery Date': '2026-12-05', 'QTY Per Delivery Date': 5000, 'Total Output': 5000, 'Balance': 0, 'Estimasi Finish': '2026-11-26', 'Remarks': 'Completed - Siap Packing & Hangtag' },
                { 'No.': 4, 'Line': 'B32', 'Buyer': 'NIKE', 'Style': 'NK-7410 Dri-FIT Polo', 'File Number': 'FN-26-0903', 'PO#': 'PO-661284', 'Order QTY': 2800, 'Prod QTY': 2830, 'Delivery Date': '2026-12-04', 'QTY Per Delivery Date': 2800, 'Total Output': 2190, 'Balance': 610, 'Estimasi Finish': '2026-12-02', 'Remarks': 'On Track - Menunggu suplai hangtag batch 2' },
                { 'No.': 5, 'Line': 'B08', 'Buyer': 'GAP', 'Style': 'GP-1184 Fleece Crew', 'File Number': 'FN-26-0918', 'PO#': 'PO-449821', 'Order QTY': 3600, 'Prod QTY': 3620, 'Delivery Date': '2026-12-01', 'QTY Per Delivery Date': 3600, 'Total Output': 2980, 'Balance': 620, 'Estimasi Finish': '2026-11-30', 'Remarks': 'On Track - Hangtag sudah standby di QC Endline' },
                { 'No.': 6, 'Line': 'B15', 'Buyer': 'ZARA', 'Style': 'ZR-5520 Cargo Jogger', 'File Number': 'FN-26-0934', 'PO#': 'PO-339104', 'Order QTY': 2400, 'Prod QTY': 2425, 'Delivery Date': '2026-11-29', 'QTY Per Delivery Date': 2400, 'Total Output': 1780, 'Balance': 620, 'Estimasi Finish': '2026-12-01', 'Remarks': 'Shortage - Bottleneck di Bartack & Elastic' }
            ],
            'line_balancing': [
                { 'No': 1, 'Line': 'B18', 'Style': 'AD-9921 Techfit Jacket', 'Module': 'Front', 'NIK': '2204198', 'Nama': 'Rina Marlina', 'Process': 'Zipper Attach', 'Output Module': 48, 'Issue': 'Cycle time tinggi (75 detik) karena handling kurva leher', 'Corrective Action': 'Pasang 3D Zipper Guide & bantu pre-pinning oleh helper' },
                { 'No': 2, 'Line': 'B12', 'Style': 'UQ-465210 AIRism Tee', 'Module': 'Backsleeve', 'NIK': '2108843', 'Nama': 'Tati Rohayati', 'Process': 'Overlock Sleeve', 'Output Module': 72, 'Issue': 'Benang bawah sering putus saat kecepatan tinggi', 'Corrective Action': 'Ganti jarum DBx1 #9 ballpoint & bersihkan looper' },
                { 'No': 3, 'Line': 'B23', 'Style': 'HM-30291 Relaxed Hoodie', 'Module': 'Hood', 'NIK': '2301129', 'Nama': 'Nurlaela', 'Process': 'Kansai Double Needle', 'Output Module': 54, 'Issue': 'WIP menumpuk 85 pcs sebelum proses Kansai', 'Corrective Action': 'Relokasi 1 OP multi-skill dari B24 selama 4 jam' },
                { 'No': 4, 'Line': 'B32', 'Style': 'NK-7410 Dri-FIT Polo', 'Module': 'Part', 'NIK': '2009512', 'Nama': 'Sri Wahyuni', 'Process': 'Box Placket Stitch', 'Output Module': 45, 'Issue': 'Operator baru mutasi, belum terbiasa pola sudut placket', 'Corrective Action': 'Pendampingan IE & penggunaan jig akrilik sudut' },
                { 'No': 5, 'Line': 'B15', 'Style': 'ZR-5520 Cargo Jogger', 'Module': 'Assembly', 'NIK': '2207631', 'Nama': 'Fitri Handayani', 'Process': 'Bartack Pocket Flap', 'Output Module': 60, 'Issue': 'Mesin bartack error sensor pemotong benang', 'Corrective Action': 'Kalibrasi pisau potong oleh mekanik area B' }
            ],
            'defect_monitoring': [
                { 'No.': 1, 'Tanggal': '2026-11-27', 'Line': 'B18', 'Buyer': 'ADIDAS', 'Style': 'AD-9921 Techfit Jacket', 'NIK': '2204198', 'Nama Operator': 'Rina Marlina', 'Proses': 'Zipper Attach', 'Defect': 'Puckering / Kerut', 'Jumlah Defect': 9 },
                { 'No.': 2, 'Tanggal': '2026-11-27', 'Line': 'B12', 'Buyer': 'UNIQLO', 'Style': 'UQ-465210 AIRism Tee', 'NIK': '2108843', 'Nama Operator': 'Tati Rohayati', 'Proses': 'Overlock Sleeve', 'Defect': 'Skip Stitch (Loncat)', 'Jumlah Defect': 6 },
                { 'No.': 3, 'Tanggal': '2026-11-27', 'Line': 'B23', 'Buyer': 'H&M', 'Style': 'HM-30291 Relaxed Hoodie', 'NIK': '2301129', 'Nama Operator': 'Nurlaela', 'Proses': 'Kansai Double Needle', 'Defect': 'Broken Stitch', 'Jumlah Defect': 5 },
                { 'No.': 4, 'Tanggal': '2026-11-26', 'Line': 'B32', 'Buyer': 'NIKE', 'Style': 'NK-7410 Dri-FIT Polo', 'NIK': '2009512', 'Nama Operator': 'Sri Wahyuni', 'Proses': 'Collar Attach', 'Defect': 'Uneven Collar (Miring)', 'Jumlah Defect': 8 },
                { 'No.': 5, 'Tanggal': '2026-11-26', 'Line': 'B15', 'Buyer': 'ZARA', 'Style': 'ZR-5520 Cargo Jogger', 'NIK': '2207631', 'Nama Operator': 'Fitri Handayani', 'Proses': 'Bartack Pocket Flap', 'Defect': 'Open Seam / Jahitan Lepas', 'Jumlah Defect': 7 },
                { 'No.': 6, 'Tanggal': '2026-11-27', 'Line': 'B08', 'Buyer': 'GAP', 'Style': 'GP-1184 Fleece Crew', 'NIK': '2104410', 'Nama Operator': 'Ai Kartika', 'Proses': 'Hemming Bottom', 'Defect': 'Oil Stain (Noda Oli)', 'Jumlah Defect': 4 }
            ]
        };

// Data contoh yang belum punya Tanggal diberi tanggal terbaru (hari ini, kemarin, dst.) agar filter tanggal bisa dicoba
(function addSampleDates() {
    const d = new Date();
    Object.keys(DEFAULT_DATA).forEach(function (k) {
        DEFAULT_DATA[k].forEach(function (row, i) {
            if (row.Tanggal) return;
            const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (i % 4));
            row.Tanggal = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
        });
    });
})();
