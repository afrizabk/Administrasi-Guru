/**
 * dashboard.js - logika halaman dashboard: cek sesi, routing menu, logout.
 */
(function () {
  "use strict";

  // ---------- Cek sesi ----------
  let currentUser = null;

  async function loadSession() {
    try {
      const res = await fetch("/api/me");
      if (res.status === 401) {
        location.replace("/");
        return false;
      }
      const data = await res.json();
      currentUser = data.user;
      document.getElementById("userName").textContent = currentUser.name;
      document.getElementById("userRole").textContent = currentUser.role || "guru";
      applyRoleRestrictions();
      return true;
    } catch {
      location.replace("/");
      return false;
    }
  }

  // ---------- Tanggal ----------
  document.getElementById("today").textContent = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // ---------- Pembatasan berdasarkan role ----------
  function isAdmin() {
    return !!currentUser && currentUser.role === "administrator";
  }

  // Guru tidak dapat melihat/mengakses menu Pengaturan
  function applyRoleRestrictions() {
    const settingsBtn = document.getElementById("settingsBtn");
    if (settingsBtn) settingsBtn.style.display = isAdmin() ? "" : "none";
  }

  // ---------- Routing menu ----------
  const PAGES = {
    "jurnal": "Jurnal",
    "daftar-hadir": "Daftar Hadir",
    "nilai": "Nilai",
    "rekap-siswa": "Rekap Siswa",
    "foto-kbm": "Foto KBM",
    "guru-wali": "Guru Wali",
    "budaya-positif": "Budaya Positif",
    "master-data-siswa": "Master Data Siswa",
    "master-data-mapel": "Master Data Mata Pelajaran",
    "pengaturan": "Pengaturan",
    "profil": "Profil",
  };

  function navigate() {
    let hash = location.hash.replace("#/", "") || "jurnal";
    if (hash === "master-data") hash = "master-data-siswa"; // alias tautan lama
    let page = PAGES[hash] ? hash : "jurnal";

    // Guru tidak boleh mengakses halaman Pengaturan
    if (page === "pengaturan" && !isAdmin()) {
      page = "jurnal";
    }

    document.querySelectorAll(".page").forEach((el) => {
      el.classList.toggle("active", el.id === "page-" + page);
    });
    document.querySelectorAll(".nav a").forEach((a) => {
      a.classList.toggle("active", a.dataset.page === page);
    });

    // Menu induk "Master Data" ikut aktif saat salah satu submenunya dibuka
    const mdParent = document.getElementById("navMasterData");
    if (mdParent) {
      mdParent.classList.toggle("active", page === "master-data-siswa" || page === "master-data-mapel");
    }

    // Tandai tombol Pengaturan di kanan atas saat halaman itu aktif
    const settingsBtn = document.getElementById("settingsBtn");
    if (settingsBtn) {
      settingsBtn.classList.toggle("active", page === "pengaturan");
    }

    // Tandai tombol Profil di kanan atas saat halaman itu aktif
    const profileBtn = document.getElementById("profileBtn");
    if (profileBtn) {
      profileBtn.classList.toggle("active", page === "profil");
    }

    document.getElementById("pageTitle").textContent = PAGES[page];
  }

  window.addEventListener("hashchange", navigate);

  // ============================================================
  // Export PDF bersama: kop surat, judul, tanda tangan, nomor halaman
  // ============================================================
  const BULAN_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

  function fetchDataUrl(url) {
    return fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error("Gagal memuat berkas");
        return res.blob();
      })
      .then((blob) => new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = () => reject(new Error("Gagal membaca berkas"));
        fr.readAsDataURL(blob);
      }));
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Gagal memuat gambar"));
      img.src = src;
    });
  }

  // Gambar apa pun -> JPEG (latar putih), aman untuk jsPDF
  function imageToJpeg(img, maxW, quality) {
    const scale = Math.min(1, maxW / img.width);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { data: canvas.toDataURL("image/jpeg", quality), w: img.width, h: img.height };
  }

  function tanggalPanjang(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
    if (!m) return String(s || "-");
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const hari = d.toLocaleDateString("id-ID", { weekday: "long" });
    return `${hari}, ${Number(m[3])} ${BULAN_ID[Number(m[2]) - 1]} ${m[1]}`;
  }

  // Batasi teks ke sejumlah baris agar kolom/kartu tetap ringkas
  function clampLines(d, text, maxW, maxLines) {
    const lines = d.splitTextToSize(String(text), maxW);
    if (lines.length <= maxLines) return lines;
    const out = lines.slice(0, maxLines);
    out[maxLines - 1] = out[maxLines - 1].replace(/\s+\S*$/, "") + "…";
    return out;
  }

  let logoPdfCache = null;
  async function ambilLogo() {
    if (logoPdfCache) return logoPdfCache;
    try {
      logoPdfCache = imageToJpeg(await loadImage(await fetchDataUrl("assets/logo-simp.png")), 400, 0.92);
    } catch {
      logoPdfCache = null;
    }
    return logoPdfCache;
  }

  // Profil wajib lengkap sebelum mencetak dokumen resmi
  async function ambilProfilPdf() {
    let profil = null;
    try {
      const res = await fetch("/api/profile");
      if (res.status === 401) { location.replace("/"); return null; }
      profil = (await res.json()).data;
    } catch { /* ditangani di bawah */ }
    if (!profil || !profil.sekolah || !profil.nama_guru || !profil.nip ||
        !profil.nama_kepsek || !profil.nip_kepsek) {
      alert("Lengkapi Profil terlebih dahulu (menu Profil): sekolah, nama guru, NIP, nama dan NIP kepala sekolah.");
      location.hash = "#/profil";
      return null;
    }
    return profil;
  }

  function periodeDariFilter(monthSel, yearSel) {
    const m = monthSel ? monthSel.value : "";
    const y = yearSel ? yearSel.value : "";
    if (m && y) return `${BULAN_ID[Number(m) - 1]} ${y}`;
    if (m) return BULAN_ID[Number(m) - 1];
    if (y) return `Tahun ${y}`;
    return "";
  }

  // Kop surat resmi untuk dokumen A4 landscape
  function pdfKop(doc, profil, logo) {
    const PW = 297, M = 12, CW = PW - 2 * M;
    if (logo) {
      const lh = 16;
      const lw = lh * logo.h / logo.w;
      doc.addImage(logo.data, "JPEG", M, 8, lw, lh);
    }
    doc.setTextColor(0);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.text("PEMERINTAH PROVINSI KALIMANTAN SELATAN", PW / 2, 11, { align: "center" });
    doc.text("DINAS PENDIDIKAN DAN KEBUDAYAAN", PW / 2, 15.8, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(String(profil.sekolah).toUpperCase(), PW / 2, 21.2, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(60);
    doc.splitTextToSize(String(profil.alamat || ""), CW - 80)
      .slice(0, 2)
      .forEach((ln, i) => doc.text(ln, PW / 2, 25.6 + i * 3.6, { align: "center" }));
    doc.setTextColor(0);
    doc.setDrawColor(0);
    doc.setLineWidth(0.7);
    doc.line(M, 33, PW - M, 33);
    doc.setLineWidth(0.25);
    doc.line(M, 34.1, PW - M, 34.1);
  }

  function pdfJudul(doc, judul, periode, y) {
    doc.setTextColor(0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(String(judul), 148.5, y, { align: "center" });
    y += 5.5;
    if (periode) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(String(periode), 148.5, y, { align: "center" });
      y += 4.5;
    }
    return y + 2;
  }

  function pdfTandaTangan(doc, profil, sy) {
    const PW = 297, M = 12, CW = PW - 2 * M;
    const tglCetak = new Date().toLocaleDateString("id-ID", {
      day: "numeric", month: "long", year: "numeric",
    });
    const leftX = M + 4, rightX = PW - M - 4;
    doc.setTextColor(0);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text("Mengetahui,", leftX, sy);
    doc.text(`Banjarmasin, ${tglCetak}`, rightX, sy, { align: "right" });
    sy += 4.8;
    doc.text("Kepala Sekolah", leftX, sy);
    doc.text("Guru Pengajar", rightX, sy, { align: "right" });
    sy += 13;

    doc.setFont("helvetica", "bold");
    const maxW = CW / 2 - 10;
    const kepsekLines = doc.splitTextToSize(String(profil.nama_kepsek), maxW);
    const guruLines = doc.splitTextToSize(String(profil.nama_guru), maxW);
    const nLines = Math.max(kepsekLines.length, guruLines.length);
    for (let i = 0; i < nLines; i++) {
      if (kepsekLines[i]) doc.text(kepsekLines[i], leftX, sy + i * 4.2);
      if (guruLines[i]) doc.text(guruLines[i], rightX, sy + i * 4.2, { align: "right" });
    }
    sy += (nLines - 1) * 4.2 + 4.4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text(`NIP. ${profil.nip_kepsek}`, leftX, sy);
    doc.text(`NIP. ${profil.nip}`, rightX, sy, { align: "right" });
  }

  function pdfNomorHalaman(doc) {
    const total = doc.getNumberOfPages();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(120);
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.text(`Halaman ${i} dari ${total}`, 285, 204, { align: "right" });
    }
  }

  function stampHariIni() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Tabel data multi-halaman dengan kop, header berulang, dan tanda tangan
  async function exportPdfTabel({ judul, filePrefix, periode, kolom, baris }) {
    const JsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!JsPDF) { alert("Library PDF belum termuat. Muat ulang halaman."); return; }
    if (!baris || !baris.length) { alert("Tidak ada data untuk diexport."); return; }
    const profil = await ambilProfilPdf();
    if (!profil) return;

    const doc = new JsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
    const PW = 297, PH = 210, M = 12, CW = PW - 2 * M;

    pdfKop(doc, profil, await ambilLogo());
    let y = pdfJudul(doc, judul, periode, 40);

    // Lebar kolom proporsional terhadap bobot
    const gap = 1.4;
    const totalW = kolom.reduce((s, k) => s + (k.weight || 1), 0);
    const widths = kolom.map((k) => (CW - gap * (kolom.length - 1)) * (k.weight || 1) / totalW);

    function drawHeader() {
      doc.setFillColor(238, 240, 255);
      doc.rect(M, y - 3.2, CW, 5.6, "F");
      doc.setTextColor(40);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.8);
      let x = M;
      kolom.forEach((k, i) => {
        const tx = k.align === "center" ? x + widths[i] / 2
          : k.align === "right" ? x + widths[i] - 1 : x + 1;
        doc.text(String(k.label), tx, y, { align: k.align || "left" });
        x += widths[i] + gap;
      });
      y += 3.8;
    }
    drawHeader();

    const barisHalaman = (row) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.6);
      const cells = kolom.map((k, i) =>
        doc.splitTextToSize(String(row[k.key] ?? ""), widths[i] - 2));
      return { cells, lines: Math.max(1, ...cells.map((c) => c.length)) };
    };

    baris.forEach((row, idx) => {
      const { cells, lines } = barisHalaman(row);
      const rowH = lines * 2.9 + 1.7;
      if (y + rowH > PH - 18) {
        doc.addPage();
        y = 22;
        drawHeader();
      }
      if (idx % 2 === 0) {
        doc.setFillColor(250, 250, 253);
        doc.rect(M, y - 2.8, CW, rowH, "F");
      }
      let x = M;
      cells.forEach((linesArr, i) => {
        const k = kolom[i];
        doc.setTextColor(30);
        doc.setFont("helvetica", k.bold ? "bold" : "normal");
        doc.setFontSize(6.6);
        linesArr.forEach((ln, li) => {
          const tx = k.align === "center" ? x + widths[i] / 2
            : k.align === "right" ? x + widths[i] - 1 : x + 1;
          doc.text(ln, tx, y + li * 2.9, { align: k.align || "left" });
        });
        x += widths[i] + gap;
      });
      doc.setDrawColor(228);
      doc.setLineWidth(0.1);
      doc.line(M, y + (lines - 1) * 2.9 + 1.2, PW - M, y + (lines - 1) * 2.9 + 1.2);
      y += rowH;
    });

    let sy = y + 8;
    if (sy + 34 > PH - 6) { doc.addPage(); sy = 24; }
    pdfTandaTangan(doc, profil, sy);
    pdfNomorHalaman(doc);
    doc.save(`${filePrefix}_${stampHariIni()}.pdf`);
  }

  // Kartu berfoto (4 per halaman) untuk halaman yang punya gambar
  async function exportPdfKartu({ judul, filePrefix, periode, entri }) {
    const JsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!JsPDF) { alert("Library PDF belum termuat. Muat ulang halaman."); return; }
    if (!entri || !entri.length) { alert("Tidak ada data untuk diexport."); return; }
    const profil = await ambilProfilPdf();
    if (!profil) return;

    const data = await Promise.all(entri.map(async (e) => {
      let img = null;
      if (e.foto) {
        try { img = await loadImage(await fetchDataUrl(e.foto)); } catch { img = null; }
      }
      return { e, img };
    }));

    const doc = new JsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
    const PW = 297, PH = 210, M = 12, CW = PW - 2 * M;

    pdfKop(doc, profil, await ambilLogo());
    let y = pdfJudul(doc, judul, periode, 40);

    const PER_PAGE = 4;
    const cardW = (CW - 6) / 2;
    const cardH = 52;
    const rowGap = 5;
    const TEXT_H = 18;
    let slot = 0;
    let rowY = y;

    data.forEach(({ e, img }) => {
      if (slot === PER_PAGE) {
        doc.addPage();
        slot = 0;
        rowY = 20;
      }
      const col = slot % 2;
      const row = Math.floor(slot / 2);
      const x = M + col * (cardW + 6);
      const top = rowY + row * (cardH + rowGap);

      doc.setTextColor(0);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      clampLines(doc, e.judul, cardW, 2)
        .forEach((ln, i) => doc.text(ln, x, top + 3.5 + i * 3.8));

      if (e.meta) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.8);
        doc.setTextColor(90);
        clampLines(doc, e.meta, cardW, 1)
          .forEach((ln, i) => doc.text(ln, x, top + 9.2 + i * 3));
      }

      if (e.isi) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(6.8);
        doc.setTextColor(60);
        clampLines(doc, e.isi, cardW, 2)
          .forEach((ln, i) => doc.text(ln, x, top + 12.6 + i * 3.1));
      }

      if (img) {
        const py = top + TEXT_H;
        const maxH = cardH - TEXT_H - 1;
        const s = Math.min(cardW / img.width, maxH / img.height);
        const fw = img.width * s;
        const fh = img.height * s;
        const jp = imageToJpeg(img, 1100, 0.85);
        const ix = x + (cardW - fw) / 2;
        doc.addImage(jp.data, "JPEG", ix, py, fw, fh);
        doc.setDrawColor(190);
        doc.setLineWidth(0.2);
        doc.rect(ix, py, fw, fh);
      }
      slot++;
    });

    let sy = rowY + Math.ceil(slot / 2) * (cardH + rowGap) + 2;
    if (sy + 34 > PH - 6) { doc.addPage(); sy = 24; }
    pdfTandaTangan(doc, profil, sy);
    pdfNomorHalaman(doc);
    doc.save(`${filePrefix}_${stampHariIni()}.pdf`);
  }

  // ---------- Master Data Mapel: dropdown Mapel & Materi ----------
  // Cache daftar mapel+materi agar tidak request berulang. Set null untuk memuat ulang.
  let mapelMasterCache = null;
  function loadMapelMaster(force) {
    if (mapelMasterCache && !force) return Promise.resolve(mapelMasterCache);
    return fetch("/api/mapel")
      .then((r) => r.json())
      .then((d) => { mapelMasterCache = (d && d.data) || []; return mapelMasterCache; })
      .catch(() => { mapelMasterCache = []; return mapelMasterCache; });
  }
  function escapeAttr(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fillMapelSelect(select, selected, placeholder) {
    if (!select) return;
    const list = mapelMasterCache || [];
    select.innerHTML = `<option value="">${placeholder || "— Pilih Mapel —"}</option>` +
      list.map((m) => `<option value="${escapeAttr(m.nama)}">${escapeAttr(m.nama)}</option>`).join("");
    if (selected && list.some((m) => m.nama === selected)) select.value = selected;
  }
  function fillMateriSelect(select, mapelNama, selected, placeholder) {
    if (!select) return;
    const m = (mapelMasterCache || []).find((x) => x.nama === mapelNama);
    const list = (m && m.materi) || [];
    select.innerHTML = `<option value="">${placeholder || "— Pilih Materi —"}</option>` +
      list.map((x) => `<option value="${escapeAttr(x.nama)}">${escapeAttr(x.nama)}</option>`).join("");
    if (selected && list.some((x) => x.nama === selected)) select.value = selected;
  }

  // Validasi: mapel/materi harus berasal dari master data.
  function mapelAda(nama) {
    return (mapelMasterCache || []).some((m) => m.nama === nama);
  }
  function materiAda(mapelNama, nama) {
    const m = (mapelMasterCache || []).find((x) => x.nama === mapelNama);
    return !!(m && (m.materi || []).some((x) => x.nama === nama));
  }

  // ---------- Paging bersama (maks 50 baris per halaman) ----------
  const PAGE_SIZE = 50;
  function createPager(containerId, onChange) {
    const el = document.getElementById(containerId);
    let page = 1;

    function render(total) {
      if (!el) return;
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      if (page > totalPages) page = totalPages;
      if (page < 1) page = 1;
      if (totalPages <= 1) { el.innerHTML = ""; return; }

      const btn = (label, p, opts) =>
        `<button type="button" class="page-btn${opts.active ? " active" : ""}"${opts.disabled ? " disabled" : ""} data-page="${p}">${label}</button>`;
      const parts = [btn("‹ Sebelumnya", page - 1, { disabled: page === 1 })];

      const pages = [];
      if (totalPages <= 9) {
        for (let p = 1; p <= totalPages; p++) pages.push(p);
      } else {
        pages.push(1);
        const start = Math.max(2, page - 2), end = Math.min(totalPages - 1, page + 2);
        if (start > 2) pages.push("...");
        for (let p = start; p <= end; p++) pages.push(p);
        if (end < totalPages - 1) pages.push("...");
        pages.push(totalPages);
      }
      pages.forEach((p) => {
        if (p === "...") parts.push('<span class="page-ellipsis">…</span>');
        else parts.push(btn(String(p), p, { active: p === page }));
      });

      parts.push(btn("Berikutnya ›", page + 1, { disabled: page === totalPages }));
      el.innerHTML = parts.join("");

      el.querySelectorAll(".page-btn").forEach((b) => {
        if (b.disabled) return;
        b.addEventListener("click", () => {
          const p = Number(b.dataset.page);
          if (p >= 1 && p <= totalPages && p !== page) { page = p; onChange(); }
        });
      });
    }

    return {
      // Baris yang ditampilkan + offset nomor urut.
      // Bila sedang difilter/dicari, semua baris ditampilkan tanpa paging.
      view(list, filtered) {
        if (filtered) {
          if (el) el.innerHTML = "";
          return { rows: list, offset: 0 };
        }
        render(list.length);
        return {
          rows: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
          offset: (page - 1) * PAGE_SIZE,
        };
      },
      slice: (list) => list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      offset: () => (page - 1) * PAGE_SIZE,
      render,
      reset() { page = 1; },
    };
  }

  // ---------- Dropdown menu Master Data ----------
  (function initNavDropdown() {
    const group = document.getElementById("navMasterDataGroup");
    const parent = document.getElementById("navMasterData");
    if (!group || !parent) return;
    parent.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = group.classList.toggle("open");
      parent.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", () => {
      group.classList.remove("open");
      parent.setAttribute("aria-expanded", "false");
    });
    group.querySelectorAll(".submenu a").forEach((a) =>
      a.addEventListener("click", () => {
        group.classList.remove("open");
        parent.setAttribute("aria-expanded", "false");
      }));
  })();

  // ---------- Logout ----------
  document.getElementById("logoutBtn").addEventListener("click", async function () {
    try {
      await fetch("/api/logout", { method: "POST" });
    } finally {
      location.replace("/");
    }
  });

  // ---------- Jurnal ----------
  initJurnal();

  // ---------- Daftar Hadir ----------
  initDaftarHadir();

  // ---------- Master Data: Siswa ----------
  initSiswa();

  // ---------- Master Data: Mapel ----------
  initMapel();

  // ---------- Foto KBM ----------
  initFotoKBM();

  // ---------- Guru Wali (Penanganan Siswa) ----------
  initPenanganan();

  // ---------- Budaya Positif ----------
  initBudayaPositif();

  // ---------- Nilai ----------
  initNilai();

  // ---------- Rekap Siswa ----------
  initRekapSiswa();

  // ---------- Master Data: Mapel ----------
  function initMapel() {
    const modal = document.getElementById("mapelModal");
    const openBtn = document.getElementById("btnAddMapel");
    const closeBtn = document.getElementById("mapelModalClose");
    const cancelBtn = document.getElementById("mapelCancel");
    const form = document.getElementById("mapelForm");
    const formError = document.getElementById("mapelFormError");
    const submitBtn = document.getElementById("mapelSubmit");
    const tbody = document.getElementById("mapelBody");
    const searchInput = document.getElementById("mapelSearchInput");
    const searchClear = document.getElementById("mapelSearchClear");
    const title = document.getElementById("mapelModalTitle");
    const pager = createPager("mapelPagination", renderRows);
    const materiList = document.getElementById("mapelMateriList");
    const addMateriBtn = document.getElementById("btnAddMateri");

    if (!modal || !openBtn || !form) return;

    let rows = [];
    let editingId = null;
    let searchTerm = "";

    function escapeHtml(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
    function setErr(field, msg) {
      const el = document.getElementById("err_m_" + field);
      if (el) el.textContent = msg;
      const wrap = el ? el.closest(".field") : null;
      if (wrap) wrap.classList.toggle("invalid", !!msg);
    }
    function clearErrors() {
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
      formError.textContent = "";
      formError.classList.remove("show");
    }

    function getFiltered() {
      if (!searchTerm) return rows;
      const q = searchTerm.toLowerCase();
      return rows.filter((r) => {
        const hay = [r.nama, ...(r.materi || []).map((m) => m.nama)].join(" ").toLowerCase();
        return hay.includes(q);
      });
    }

    // ---------- Baris input materi (bisa lebih dari satu) ----------
    function addMateriRow(value) {
      if (!materiList) return;
      const row = document.createElement("div");
      row.className = "materi-row";
      row.innerHTML = `<input type="text" class="materi-input" maxlength="200" placeholder="Nama materi" value="${escapeHtml(value || "")}" />
        <button type="button" class="btn-remove-materi" title="Hapus materi" aria-label="Hapus materi">✖</button>`;
      row.querySelector(".btn-remove-materi").addEventListener("click", () => row.remove());
      materiList.appendChild(row);
    }
    function clearMateriRows() {
      if (materiList) materiList.innerHTML = "";
    }
    function getMateriValues() {
      return [...(materiList ? materiList.querySelectorAll(".materi-input") : [])]
        .map((i) => i.value.trim())
        .filter(Boolean);
    }

    function renderRows() {
      if (!tbody) return;
      const list = getFiltered();
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-row">Belum ada data mapel. Klik "+ Tambah Mapel".</td></tr>';
        pager.render(0);
        return;
      }
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-row">Tidak ada mapel yang cocok.</td></tr>';
        pager.render(0);
        return;
      }
      const view = pager.view(list, !!searchTerm);
      tbody.innerHTML = view.rows.map((r, i) => `<tr>
        <td>${view.offset + i + 1}</td>
        <td>${escapeHtml(r.nama)}</td>
        <td>${(r.materi || []).map((m) => `<span class="chip chip-bk">${escapeHtml(m.nama)}</span>`).join(" ") || "-"}</td>
        <td class="cell-actions">
          <button class="btn-edit" data-edit="${r.id}" title="Edit" aria-label="Edit">✏️</button>
          <button class="btn-delete" data-del="${r.id}" title="Hapus" aria-label="Hapus">🗑️</button>
        </td>
      </tr>`).join("");
      tbody.querySelectorAll("[data-edit]").forEach((b) =>
        b.addEventListener("click", () => openEdit(Number(b.dataset.edit))));
      tbody.querySelectorAll("[data-del]").forEach((b) =>
        b.addEventListener("click", () => deleteRow(Number(b.dataset.del))));
    }

    function loadRows() {
      mapelMasterCache = null; // data master berubah: paksa halaman lain memuat ulang
      fetch("/api/mapel")
        .then((r) => r.json())
        .then((d) => { rows = (d && d.data) || []; renderRows(); })
        .catch(() => {
          if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="empty-row">Gagal memuat data.</td></tr>';
        });
    }

    function openModal(t) {
      if (title) title.textContent = t;
      modal.classList.add("show");
      modal.setAttribute("aria-hidden", "false");
      setTimeout(() => document.getElementById("m_nama").focus(), 50);
    }
    function closeModal() {
      modal.classList.remove("show");
      modal.setAttribute("aria-hidden", "true");
    }
    function openEdit(id) {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      form.reset();
      clearErrors();
      form.nama.value = row.nama || "";
      clearMateriRows();
      (row.materi || []).forEach((m) => addMateriRow(m.nama));
      if (!(row.materi || []).length) addMateriRow("");
      submitBtn.textContent = "Simpan Perubahan";
      openModal("Edit Mapel");
    }
    async function deleteRow(id) {
      const row = rows.find((r) => r.id === id);
      if (!confirm(`Hapus mapel "${row ? row.nama : ""}"?`)) return;
      try {
        const res = await fetch(`/api/mapel/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) loadRows();
        else alert(data.message || "Gagal menghapus data.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    openBtn.addEventListener("click", () => {
      editingId = null;
      form.reset();
      clearErrors();
      clearMateriRows();
      addMateriRow("");
      submitBtn.textContent = "Simpan";
      openModal("Tambah Mapel");
    });
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (cancelBtn) cancelBtn.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.classList.contains("show")) closeModal();
    });

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      clearErrors();
      const nama = form.nama.value.trim();
      const materi = getMateriValues();
      if (!nama) { setErr("nama", "Nama mapel wajib diisi."); return; }
      if (!materi.length) { setErr("materi", "Minimal satu materi mapel."); return; }

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
      try {
        const url = editingId ? `/api/mapel/${editingId}` : "/api/mapel";
        const res = await fetch(url, {
          method: editingId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nama, materi }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) { closeModal(); loadRows(); return; }
        if (data.fieldErrors) {
          if (data.fieldErrors.nama) setErr("nama", data.fieldErrors.nama);
          if (data.fieldErrors.materi) setErr("materi", data.fieldErrors.materi);
        }
        formError.textContent = data.message || "Gagal menyimpan. Coba lagi.";
        formError.classList.add("show");
      } catch {
        formError.textContent = "Tidak dapat terhubung ke server.";
        formError.classList.add("show");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    });

    if (addMateriBtn) addMateriBtn.addEventListener("click", () => addMateriRow(""));
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        searchTerm = searchInput.value.trim();
        pager.reset();
        renderRows();
      });
    }
    if (searchClear) {
      searchClear.addEventListener("click", () => {
        searchTerm = "";
        if (searchInput) searchInput.value = "";
        pager.reset();
        renderRows();
      });
    }

    // ---------- Import CSV ----------
    // Format: header "Nama Mapel, Materi". Beberapa materi dalam satu sel
    // dipisahkan tanda | . Pemisah kolom ( , ; tab ) dideteksi otomatis.
    function parseCsvText(text) {
      text = String(text).replace(/^﻿/, ""); // buang BOM UTF-8 dari Excel
      const firstLine = text.split(/\r?\n/, 1)[0] || "";
      const candidates = [",", ";", "\t", "|"].map((d) => [d, firstLine.split(d).length - 1]);
      candidates.sort((a, b) => b[1] - a[1]);
      const delim = candidates[0][1] > 0 ? candidates[0][0] : ",";
      const rows = [];
      let row = [], field = "", inQuotes = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
          if (ch === '"') {
            if (text[i + 1] === '"') { field += '"'; i++; }
            else inQuotes = false;
          } else field += ch;
          continue;
        }
        if (ch === '"') { if (field === "") inQuotes = true; else field += ch; }
        else if (ch === delim) { row.push(field); field = ""; }
        else if (ch === "\r") { /* abaikan */ }
        else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
        else field += ch;
      }
      if (field !== "" || row.length) { row.push(field); rows.push(row); }
      return rows;
    }

    function parseMapelCsv(text) {
      const raw = parseCsvText(text);
      if (!raw.length) return null;
      const header = raw[0].map((h) => String(h || "").trim().toLowerCase().replace(/\s+/g, " "));
      const findCol = (names) => header.findIndex((h) => names.includes(h));
      const iNama = findCol(["nama mapel", "mapel", "nama", "mata pelajaran"]);
      const iMateri = findCol(["materi", "materi mapel", "daftar materi"]);
      if (iNama === -1) return null;
      const out = [];
      for (let r = 1; r < raw.length; r++) {
        const cells = raw[r];
        if (!cells.some((c) => String(c).trim() !== "")) continue; // lewati baris kosong
        const nama = String(cells[iNama] ?? "").trim();
        const materi = (iMateri >= 0 ? String(cells[iMateri] ?? "") : "")
          .split("|").map((s) => s.trim()).filter(Boolean);
        out.push({ nama, materi });
      }
      return out;
    }

    const importBtn = document.getElementById("btnImportMapel");
    const csvInput = document.getElementById("mapelCsvInput");
    if (importBtn && csvInput) {
      importBtn.addEventListener("click", () => {
        csvInput.value = "";
        csvInput.click();
      });
      csvInput.addEventListener("change", async () => {
        const file = csvInput.files && csvInput.files[0];
        if (!file) return;
        try {
          const rowsImport = parseMapelCsv(await file.text());
          if (!rowsImport || !rowsImport.length) {
            alert("File CSV kosong atau kolomnya tidak dikenali.\nPastikan baris pertama adalah header: Nama Mapel, Materi\n(Pisahkan beberapa materi dalam satu sel dengan tanda |)");
            return;
          }
          if (!confirm(`Akan mengimpor ${rowsImport.length} baris mapel dari "${file.name}". Lanjutkan?`)) return;

          const res = await fetch("/api/mapel/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows: rowsImport }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok) {
            loadRows();
            let msg = `Impor selesai.\nMapel baru: ${data.imported}\nMateri ditambahkan: ${data.materi}\nBaris dilewati: ${data.skipped}`;
            if (data.errors && data.errors.length) msg += "\n\nCatatan:\n" + data.errors.join("\n");
            alert(msg);
          } else {
            alert(data.message || "Gagal mengimpor data.");
          }
        } catch (err) {
          alert("Gagal membaca file: " + err.message);
        }
      });
    }

    loadRows();
  }

  // ---------- Rekap Siswa: laporan kehadiran per bulan ----------
  // Sumber data: master data siswa (NIS/nama/JK) + detail daftar hadir (H/S/I/A).
  function initRekapSiswa() {
    const tbody = document.getElementById("rekapBody");
    const monthSel = document.getElementById("rekapMonth");
    const yearSel = document.getElementById("rekapYear");
    const kelasSel = document.getElementById("rekapKelas");
    const angkatanSel = document.getElementById("rekapAngkatan");
    const pager = createPager("rekapPagination", renderRows);

    if (!tbody) return;

    let siswaRows = [];
    let jurnalRows = [];

    function escapeHtml(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
    // Minggu ke berapa dalam 1 bulan: tanggal 1-7 = M1, 8-14 = M2, dst.
    const weekOf = (day) => Math.min(5, Math.max(1, Math.ceil(day / 7)));
    function statusOf(pct) {
      if (pct >= 90) return { label: "Sangat Baik", cls: "chip-done" };
      if (pct >= 80) return { label: "Baik", cls: "chip-bk" };
      if (pct >= 70) return { label: "Cukup", cls: "chip-monitor" };
      return { label: "Kurang", cls: "chip-eskalasi" };
    }

    function populateYears() {
      if (!yearSel) return;
      const cur = yearSel.value;
      const years = [...new Set(
        jurnalRows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(cur)) yearSel.value = cur;
    }

    function populateKelas() {
      if (!kelasSel) return;
      const cur = kelasSel.value;
      const kelas = [...new Set(
        siswaRows.map((s) => String(s.kelas || "").trim()).filter(Boolean)
      )].sort((a, b) => a.localeCompare(b, "id", { sensitivity: "base" }));
      kelasSel.innerHTML = '<option value="">Semua Kelas</option>' +
        kelas.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
      if (kelas.includes(cur)) kelasSel.value = cur;
    }

    function populateAngkatan() {
      if (!angkatanSel) return;
      const cur = angkatanSel.value;
      const list = [...new Set(
        siswaRows.map((s) => String(s.tahun || "").trim()).filter(Boolean)
      )].sort((a, b) => b.localeCompare(a, "id", { numeric: true }));
      angkatanSel.innerHTML = '<option value="">Semua Angkatan</option>' +
        list.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
      if (list.includes(cur)) angkatanSel.value = cur;
    }

    function computeRows() {
      const year = yearSel ? yearSel.value : "";
      const month = monthSel ? monthSel.value : "";
      const kelasFilter = kelasSel ? kelasSel.value : "";
      const angkatanFilter = angkatanSel ? angkatanSel.value : "";

      // Kumpulkan status per siswa (dari detail daftar hadir) pada periode terpilih
      const per = new Map();
      for (const j of jurnalRows) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(j.tanggal || ""));
        if (!m) continue;
        if (year && m[1] !== year) continue;
        if (month && m[2] !== month) continue;
        let detail = [];
        try { detail = j.detail ? JSON.parse(j.detail) : []; } catch { detail = []; }
        if (!detail.length) continue;
        const w = weekOf(Number(m[3])) - 1;
        for (const d of detail) {
          const key = d.siswa_id != null ? "id:" + d.siswa_id : "nm:" + String(d.nama || "").trim().toLowerCase();
          let agg = per.get(key);
          if (!agg) { agg = { key, nama: d.nama || "", m: [0, 0, 0, 0, 0], H: 0, I: 0, S: 0, A: 0 }; per.set(key, agg); }
          const st = ["H", "S", "I", "A"].includes(d.status) ? d.status : "H";
          if (st === "H") { agg.H++; agg.m[w]++; }
          else if (st === "S") agg.S++;
          else if (st === "I") agg.I++;
          else agg.A++;
        }
      }

      function makeRow(s, agg) {
        const m = agg ? agg.m : [0, 0, 0, 0, 0];
        const H = agg ? agg.H : 0, I = agg ? agg.I : 0, S = agg ? agg.S : 0, A = agg ? agg.A : 0;
        const total = H + I + S + A;
        const pct = total ? (H / total) * 100 : 0;
        return {
          nis: s ? s.nis : "-",
          nama: s ? s.nama : (agg && agg.nama) || "(tidak dikenal)",
          jk: s ? s.jk : "-",
          m, H, I, S, A,
          pct,
          status: statusOf(pct),
        };
      }

      // Tampilkan SEMUA siswa; siswa tanpa data kehadiran dihitung 0.
      const out = [];
      const used = new Set();
      for (const s of siswaRows) {
        if (kelasFilter && String(s.kelas || "") !== kelasFilter) continue;
        if (angkatanFilter && String(s.tahun || "") !== angkatanFilter) continue;
        const kId = "id:" + s.id;
        const kNm = "nm:" + String(s.nama || "").trim().toLowerCase();
        const agg = per.get(kId) || per.get(kNm) || null;
        if (per.has(kId)) used.add(kId);
        if (per.has(kNm)) used.add(kNm);
        out.push(makeRow(s, agg));
      }
      // Entri kehadiran milik siswa yang sudah tidak ada di master data
      if (!kelasFilter && !angkatanFilter) {
        for (const agg of per.values()) {
          if (used.has(agg.key)) continue;
          out.push(makeRow(null, agg));
        }
      }
      out.sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id", { sensitivity: "base" }));
      return out;
    }

    function renderRows() {
      const list = computeRows();
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="14" class="empty-row">Belum ada data kehadiran pada periode ini.</td></tr>';
        pager.render(0);
        return;
      }
      const view = pager.view(list, !!((monthSel && monthSel.value) || (yearSel && yearSel.value) || (kelasSel && kelasSel.value) || (angkatanSel && angkatanSel.value)));
      tbody.innerHTML = view.rows.map((r) => `<tr>
        <td>${escapeHtml(r.nis || "-")}</td>
        <td>${escapeHtml(r.nama)}</td>
        <td>${escapeHtml(r.jk || "-")}</td>
        ${r.m.map((n) => `<td>${n}</td>`).join("")}
        <td>${r.H}</td>
        <td>${r.I}</td>
        <td>${r.S}</td>
        <td>${r.A}</td>
        <td>${r.pct.toFixed(1)}%</td>
        <td><span class="chip ${r.status.cls}">${r.status.label}</span></td>
      </tr>`).join("");
    }

    function loadData() {
      Promise.all([
        fetch("/api/siswa").then((r) => r.json()).catch(() => ({})),
        fetch("/api/jurnal").then((r) => r.json()).catch(() => ({})),
      ]).then(([ds, dj]) => {
        siswaRows = (ds && ds.data) || [];
        jurnalRows = (dj && dj.data) || [];
        populateYears();
        populateKelas();
        populateAngkatan();
        renderRows();
      });
    }

    // Export PDF Rekap Siswa
    const pdfBtn = document.getElementById("btnExportRekapPdf");
    async function exportRekapPdf() {
      const list = computeRows();
      await exportPdfTabel({
        judul: "REKAP KEHADIRAN SISWA",
        filePrefix: "rekap_siswa",
        periode: periodeDariFilter(
          document.getElementById("rekapMonth"),
          document.getElementById("rekapYear")
        ),
        kolom: [
          { label: "NIS", key: "nis", weight: 6 },
          { label: "Nama Siswa", key: "nama", weight: 16 },
          { label: "JK", key: "jk", weight: 3, align: "center" },
          { label: "M1", key: "m1", weight: 3, align: "center" },
          { label: "M2", key: "m2", weight: 3, align: "center" },
          { label: "M3", key: "m3", weight: 3, align: "center" },
          { label: "M4", key: "m4", weight: 3, align: "center" },
          { label: "M5", key: "m5", weight: 3, align: "center" },
          { label: "H", key: "H", weight: 3, align: "center" },
          { label: "I", key: "I", weight: 3, align: "center" },
          { label: "S", key: "S", weight: 3, align: "center" },
          { label: "A", key: "A", weight: 3, align: "center" },
          { label: "%", key: "pct", weight: 4, align: "center" },
          { label: "Status", key: "status", weight: 8 },
        ],
        baris: list.map((r) => ({
          nis: r.nis || "",
          nama: r.nama,
          jk: r.jk || "",
          m1: r.m[0], m2: r.m[1], m3: r.m[2], m4: r.m[3], m5: r.m[4],
          H: r.H, I: r.I, S: r.S, A: r.A,
          pct: Number(r.pct.toFixed(1)),
          status: r.status.label,
        })),
      });
    }
    if (pdfBtn) pdfBtn.addEventListener("click", exportRekapPdf);

    if (monthSel) monthSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (yearSel) yearSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (kelasSel) kelasSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (angkatanSel) angkatanSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    // Ikut menyegarkan saat data kehadiran berubah dari halaman lain
    document.addEventListener("jurnal:reload", loadData);
    document.addEventListener("daftarhadir:reload", loadData);

    loadData();
  }

  function initSiswa() {
    const modal = document.getElementById("siswaModal");
    const openBtn = document.getElementById("btnAddSiswa");
    const closeBtn = document.getElementById("siswaModalClose");
    const cancelBtn = document.getElementById("siswaCancel");
    const form = document.getElementById("siswaForm");
    const formError = document.getElementById("siswaFormError");
    const submitBtn = document.getElementById("siswaSubmit");
    const tbody = document.getElementById("siswaBody");
    const pagination = document.getElementById("siswaPagination");
    const searchField = document.getElementById("siswaSearchField");
    const searchInput = document.getElementById("siswaSearchInput");
    const searchClear = document.getElementById("siswaSearchClear");

    if (!modal || !openBtn || !form) return;

    let editingId = null;
    let siswaRows = [];

    const PAGE_SIZE = 50;
    let currentPage = 1;

    // ---------- Pencarian / filter siswa ----------
    let searchFieldName = "nama";
    let searchTerm = "";

    function fieldValue(r, field) {
      if (field === "tanggal_lahir") {
        return `${r.tanggal_lahir || ""} ${formatTanggal(r.tanggal_lahir)}`.trim();
      }
      return r[field] == null ? "" : String(r[field]);
    }

    function getFilteredRows() {
      const term = searchTerm.trim().toLowerCase();
      if (!term) return siswaRows;
      return siswaRows.filter((r) => fieldValue(r, searchFieldName).toLowerCase().indexOf(term) !== -1);
    }

    if (searchField) {
      searchField.addEventListener("change", function () {
        searchFieldName = searchField.value;
        currentPage = 1;
        renderSiswaPage();
      });
    }
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        searchTerm = searchInput.value;
        currentPage = 1;
        renderSiswaPage();
      });
    }
    if (searchClear) {
      searchClear.addEventListener("click", function () {
        if (searchInput) searchInput.value = "";
        searchTerm = "";
        currentPage = 1;
        renderSiswaPage();
      });
    }

    function openModal(title) {
      modal.querySelector(".modal-header h3").textContent = title;
      modal.classList.add("show");
      modal.setAttribute("aria-hidden", "false");
      setTimeout(() => document.getElementById("s_tahun").focus(), 50);
    }

    openBtn.addEventListener("click", function () {
      editingId = null;
      form.reset();
      clearErrors();
      hideFormError();
      submitBtn.textContent = "Simpan";
      openModal("Tambah Siswa");
    });

    function openEdit(row) {
      editingId = row.id;
      clearErrors();
      hideFormError();
      form.tahun.value = row.tahun;
      form.nis.value = row.nis;
      form.nisn.value = row.nisn;
      form.nama.value = row.nama;
      form.jk.value = row.jk;
      form.kelas.value = row.kelas;
      form.tempat_lahir.value = row.tempat_lahir || "";
      form.tanggal_lahir.value = row.tanggal_lahir || "";
      form.agama.value = row.agama || "";
      form.alamat.value = row.alamat || "";
      form.nama_ayah.value = row.nama_ayah || "";
      form.nama_ibu.value = row.nama_ibu || "";
      submitBtn.textContent = "Simpan Perubahan";
      openModal("Edit Siswa");
    }

    function closeModal() {
      modal.classList.remove("show");
      modal.setAttribute("aria-hidden", "true");
    }
    closeBtn.addEventListener("click", closeModal);
    cancelBtn.addEventListener("click", closeModal);
    modal.addEventListener("click", function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("show")) closeModal();
    });

    function clearErrors() {
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }
    function hideFormError() {
      formError.textContent = "";
      formError.classList.remove("show");
    }
    function showFormError(msg) {
      formError.textContent = msg;
      formError.classList.add("show");
    }
    function setFieldError(name, msg) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const field = input.closest(".field");
      field.classList.add("invalid");
      const err = field.querySelector(".error");
      if (err) err.textContent = msg;
    }

    function validate() {
      clearErrors();
      let ok = true;
      const v = (n) => form.querySelector(`[name="${n}"]`).value.trim();

      if (!/^\d{4}\/\d{4}$/.test(v("tahun"))) { setFieldError("tahun", "Contoh: 2025/2026."); ok = false; }
      if (!v("nis") || v("nis").length > 30) { setFieldError("nis", "Wajib diisi, maks 30 karakter."); ok = false; }
      if (!v("nisn") || v("nisn").length > 20) { setFieldError("nisn", "Wajib diisi, maks 20 karakter."); ok = false; }
      if (!v("nama") || v("nama").length > 100) { setFieldError("nama", "Wajib diisi, maks 100 karakter."); ok = false; }
      if (!["L", "P"].includes(v("jk"))) { setFieldError("jk", "Pilih L/P."); ok = false; }
      if (!v("kelas")) { setFieldError("kelas", "Pilih kelas."); ok = false; }
      if (v("tempat_lahir").length > 100) { setFieldError("tempat_lahir", "Maks 100 karakter."); ok = false; }
      if (v("tanggal_lahir") && !/^\d{4}-\d{2}-\d{2}$/.test(v("tanggal_lahir"))) { setFieldError("tanggal_lahir", "Tanggal tidak valid."); ok = false; }
      if (v("agama").length > 30) { setFieldError("agama", "Maks 30 karakter."); ok = false; }
      if (v("alamat").length > 300) { setFieldError("alamat", "Maks 300 karakter."); ok = false; }
      if (v("nama_ayah").length > 100) { setFieldError("nama_ayah", "Maks 100 karakter."); ok = false; }
      if (v("nama_ibu").length > 100) { setFieldError("nama_ibu", "Maks 100 karakter."); ok = false; }

      return ok;
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      hideFormError();
      if (!validate()) return;

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";

      const payload = {
        tahun: form.tahun.value.trim(),
        nis: form.nis.value.trim(),
        nisn: form.nisn.value.trim(),
        nama: form.nama.value.trim(),
        jk: form.jk.value,
        kelas: form.kelas.value,
        tempat_lahir: form.tempat_lahir.value.trim(),
        tanggal_lahir: form.tanggal_lahir.value,
        agama: form.agama.value,
        alamat: form.alamat.value.trim(),
        nama_ayah: form.nama_ayah.value.trim(),
        nama_ibu: form.nama_ibu.value.trim(),
      };

      try {
        const url = editingId ? `/api/siswa/${editingId}` : "/api/siswa";
        const method = editingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.ok) {
          closeModal();
          if (!editingId) currentPage = 1;
          loadSiswa();
          return;
        }
        if (data.fieldErrors) {
          Object.entries(data.fieldErrors).forEach(([k, msg]) => setFieldError(k, msg));
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    });

    async function loadSiswa() {
      if (!tbody) return;
      try {
        const res = await fetch("/api/siswa");
        if (res.status === 401) { location.replace("/"); return; }
        const data = await res.json();
        siswaRows = data.data || [];

        const totalPages = Math.max(1, Math.ceil(siswaRows.length / PAGE_SIZE));
        if (currentPage > totalPages) currentPage = totalPages;
        if (currentPage < 1) currentPage = 1;

        renderSiswaPage();
      } catch {
        tbody.innerHTML = '<tr><td colspan="14" class="empty-row">Gagal memuat data.</td></tr>';
        if (pagination) pagination.innerHTML = "";
      }
    }

    function renderSiswaPage() {
      if (!tbody) return;
      const rows = getFilteredRows();
      const total = rows.length;

      if (siswaRows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="13" class="empty-row">Belum ada data siswa. Klik "+ Tambah Siswa" untuk menambah.</td></tr>';
        if (pagination) pagination.innerHTML = "";
        return;
      }
      if (total === 0) {
        tbody.innerHTML = '<tr><td colspan="13" class="empty-row">Tidak ada hasil yang cocok dengan pencarian.</td></tr>';
        if (pagination) pagination.innerHTML = "";
        return;
      }

      // Saat mencari: tampilkan semua hasil tanpa paging.
      let totalPages = 0;
      let pageRows;
      if (searchTerm) {
        pageRows = rows;
        if (pagination) pagination.innerHTML = "";
      } else {
        totalPages = Math.ceil(total / PAGE_SIZE);
        if (currentPage > totalPages) currentPage = totalPages;
        const start = (currentPage - 1) * PAGE_SIZE;
        pageRows = rows.slice(start, start + PAGE_SIZE);
      }

      tbody.innerHTML = pageRows
        .map(
          (r) => `<tr>
              <td>${escapeHtml(r.tahun)}</td>
              <td>${escapeHtml(r.nis)}</td>
              <td>${escapeHtml(r.nisn)}</td>
              <td>${escapeHtml(r.nama)}</td>
              <td>${escapeHtml(r.jk)}</td>
              <td>${escapeHtml(r.kelas)}</td>
              <td>${escapeHtml(r.tempat_lahir || "-")}</td>
              <td>${formatTanggal(r.tanggal_lahir)}</td>
              <td>${escapeHtml(r.agama || "-")}</td>
              <td>${escapeHtml(r.alamat || "-")}</td>
              <td>${escapeHtml(r.nama_ayah || "-")}</td>
              <td>${escapeHtml(r.nama_ibu || "-")}</td>
              <td class="cell-actions">
                <button type="button" class="btn-edit" data-id="${r.id}" title="Edit" aria-label="Edit">✏️</button>
                <button type="button" class="btn-delete" data-id="${r.id}" title="Hapus" aria-label="Hapus">🗑️</button>
              </td>
            </tr>`
        )
        .join("");

      tbody.querySelectorAll(".btn-edit").forEach((btn) => {
        btn.addEventListener("click", function () {
          const row = siswaRows.find((x) => x.id === Number(btn.dataset.id));
          if (row) openEdit(row);
        });
      });
      tbody.querySelectorAll(".btn-delete").forEach((btn) => {
        btn.addEventListener("click", function () {
          const row = siswaRows.find((x) => x.id === Number(btn.dataset.id));
          if (row) deleteSiswa(row);
        });
      });

      renderPagination(totalPages);
    }

    function renderPagination(totalPages) {
      if (!pagination) return;
      if (totalPages <= 1) { pagination.innerHTML = ""; return; }

      const parts = [];
      const btn = (label, page, opts) =>
        `<button type="button" class="page-btn${opts.active ? " active" : ""}"${opts.disabled ? " disabled" : ""} data-page="${page}">${label}</button>`;

      parts.push(btn("‹ Sebelumnya", currentPage - 1, { active: false, disabled: currentPage === 1 }));

      const pages = pageList(currentPage, totalPages);
      pages.forEach((p) => {
        if (p === "...") parts.push('<span class="page-ellipsis">…</span>');
        else parts.push(btn(String(p), p, { active: p === currentPage, disabled: false }));
      });

      parts.push(btn("Berikutnya ›", currentPage + 1, { active: false, disabled: currentPage === totalPages }));

      pagination.innerHTML = parts.join("");

      pagination.querySelectorAll(".page-btn").forEach((b) => {
        if (b.disabled) return;
        b.addEventListener("click", function () {
          const p = Number(b.dataset.page);
          if (p >= 1 && p <= totalPages && p !== currentPage) {
            currentPage = p;
            renderSiswaPage();
          }
        });
      });
    }

    function pageList(current, total) {
      if (total <= 7) {
        return Array.from({ length: total }, (_, i) => i + 1);
      }
      const set = new Set([1, 2, current - 1, current, current + 1, total - 1, total]);
      const sorted = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
      const out = [];
      let prev = 0;
      for (const n of sorted) {
        if (prev && n - prev > 1) out.push("...");
        out.push(n);
        prev = n;
      }
      return out;
    }

    async function deleteSiswa(row) {
      const label = `${row.nama} (${row.nis})`;
      if (!confirm(`Hapus siswa "${label}"?\nTindakan ini tidak dapat dibatalkan.`)) return;

      try {
        const res = await fetch(`/api/siswa/${row.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          loadSiswa();
          return;
        }
        if (res.status === 401) { location.replace("/"); return; }
        alert(data.message || "Gagal menghapus data.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }

    function formatTanggal(s) {
      if (!s) return "-";
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m) return s;
      return `${m[3]}/${m[2]}/${m[1]}`;
    }

    // ---------- Import CSV ----------
    const importBtn = document.getElementById("btnImportSiswa");
    const csvInput = document.getElementById("siswaCsvInput");

    if (importBtn && csvInput) {
      importBtn.addEventListener("click", function () {
        csvInput.value = "";
        csvInput.click();
      });

      csvInput.addEventListener("change", async function () {
        const file = csvInput.files && csvInput.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          const rows = parseCsvStudents(text);
          if (!rows.length) {
            alert("File CSV kosong atau kolomnya tidak dikenali.\nPastikan baris pertama adalah header: Tahun, NIS, NISN, Nama Siswa, L/P, Kelas, Tempat Lahir, Tanggal Lahir, Agama, Alamat, Nama Ayah, Nama Ibu.");
            return;
          }
          if (!confirm(`Akan mengimpor ${rows.length} baris siswa dari "${file.name}". Lanjutkan?`)) return;

          const res = await fetch("/api/siswa/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok) {
            loadSiswa();
            reportImport(data);
          } else {
            alert(data.message || "Gagal mengimpor data.");
          }
        } catch (err) {
          alert("Gagal membaca file: " + err.message);
        }
      });
    }

    // Parse CSV siswa: deteksi header lalu petakan ke field data
    function parseCsvStudents(text) {
      const raw = parseCsv(text);
      if (!raw.length) return [];

      const HEADER_MAP = {
        "tahun": "tahun",
        "nis": "nis",
        "nisn": "nisn",
        "nama": "nama",
        "nama siswa": "nama",
        "jk": "jk",
        "l/p": "jk",
        "lp": "jk",
        "jenis kelamin": "jk",
        "kelas": "kelas",
        "tempat lahir": "tempat_lahir",
        "tempat_lahir": "tempat_lahir",
        "tanggal lahir": "tanggal_lahir",
        "tanggal_lahir": "tanggal_lahir",
        "agama": "agama",
        "alamat": "alamat",
        "nama ayah": "nama_ayah",
        "nama_ayah": "nama_ayah",
        "nama ibu": "nama_ibu",
        "nama_ibu": "nama_ibu",
      };

      const header = raw[0].map((h) => normalizeHeader(h));
      const fieldIndex = {};
      header.forEach((h, i) => {
        const field = HEADER_MAP[h];
        if (field && fieldIndex[field] === undefined) fieldIndex[field] = i;
      });

      const rows = [];
      for (let r = 1; r < raw.length; r++) {
        const cells = raw[r];
        if (!cells.some((c) => String(c).trim() !== "")) continue; // lewati baris kosong
        const obj = {};
        for (const [field, idx] of Object.entries(fieldIndex)) {
          obj[field] = (cells[idx] ?? "").toString().trim();
        }
        if (obj.tanggal_lahir !== undefined) obj.tanggal_lahir = normalizeTanggalLahir(obj.tanggal_lahir);
        rows.push(obj);
      }
      return rows;
    }

    function normalizeHeader(h) {
      return String(h || "").trim().toLowerCase().replace(/\s+/g, " ");
    }

    // Ubah tanggal lahir dari CSV (DD/MM/YYYY, DD-MM-YYYY, dsb.) ke YYYY-MM-DD
    function normalizeTanggalLahir(v) {
      const s = String(v || "").trim();
      if (!s) return "";
      let m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(s);
      if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
      if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
      return s; // biarkan apa adanya; server akan memvalidasi
    }

    // Parser CSV sederhana: mendukung kutipan "...", pemisah koma/titik-koma/tab, dan baris baru
    function parseCsv(text) {
      text = String(text).replace(/^﻿/, ""); // buang BOM UTF-8 dari Excel
      const delim = detectDelimiter(text);
      const rows = [];
      let row = [], field = "", inQuotes = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
          if (ch === '"') {
            if (text[i + 1] === '"') { field += '"'; i++; }
            else inQuotes = false;
          } else {
            field += ch;
          }
          continue;
        }
        if (ch === '"') {
          if (field === "") inQuotes = true;
          else field += ch;
        } else if (ch === delim) {
          row.push(field);
          field = "";
        } else if (ch === "\r") {
          // abaikan carriage return
        } else if (ch === "\n") {
          row.push(field);
          field = "";
          rows.push(row);
          row = [];
        } else {
          field += ch;
        }
      }
      if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
      }
      return rows;
    }

    // Deteksi pemisah dari baris pertama (di luar tanda kutip): , ; tab atau |
    function detectDelimiter(text) {
      const firstLine = text.split(/\r?\n/, 1)[0] || "";
      const candidates = [",", ";", "\t", "|"];
      let best = ",", bestCount = 0;
      for (const d of candidates) {
        let count = 0, inQuotes = false;
        for (let i = 0; i < firstLine.length; i++) {
          const ch = firstLine[i];
          if (ch === '"') inQuotes = !inQuotes;
          else if (!inQuotes && ch === d) count++;
        }
        if (count > bestCount) { bestCount = count; best = d; }
      }
      return best;
    }

    function reportImport(data) {
      const n = data.imported || 0;
      const skipped = data.skipped || 0;
      const errs = data.errors || [];
      const list = errs.slice(0, 10).map((e) => `Baris ${e.row}: ${formatFieldErrors(e.fieldErrors)}`);
      const more = errs.length > 10 ? `\n… dan ${errs.length - 10} baris lainnya.` : "";
      const skipNote = skipped ? ` ${skipped} baris dilewati (NIS sudah ada).` : "";
      if (n && !errs.length) {
        alert(`Berhasil mengimpor ${n} siswa.${skipNote}`);
      } else if (n) {
        alert(`Berhasil ${n} siswa, ${errs.length} baris gagal.${skipNote}\n\n${list.join("\n")}${more}`);
      } else if (skipped && !errs.length) {
        alert(`Tidak ada data baru.${skipNote}`);
      } else {
        alert(`Tidak ada baris yang berhasil diimpor.${skipNote}\n\n${list.join("\n")}${more}`);
      }
    }

    function formatFieldErrors(fe) {
      return Object.values(fe || {}).join("; ");
    }

    loadSiswa();
  }

  function initFotoKBM() {
    const formWrap = document.getElementById("fotoFormWrap");
    const openBtn = document.getElementById("btnAddFoto");
    const cancelBtn = document.getElementById("fotoCancel");
    const form = document.getElementById("fotoForm");
    const formError = document.getElementById("fotoFormError");
    const submitBtn = document.getElementById("fotoSubmit");
    const fileInput = document.getElementById("f_foto");
    const preview = document.getElementById("fotoPreview");
    const grid = document.getElementById("fotoGrid");
    const viewer = document.getElementById("fotoViewer");
    const viewerClose = document.getElementById("fotoViewerClose");
    const viewerImg = document.getElementById("fotoViewerImg");
    const viewerEdit = document.getElementById("fotoViewerEdit");
    const viewerDelete = document.getElementById("fotoViewerDelete");
    const pager = createPager("fotoPagination", renderFotos);
    const kelasSelect = document.getElementById("f_kelas");
    const angkatanSelect = document.getElementById("f_angkatan");
    const mapelSelect = document.getElementById("f_mapel");
    const materiSelect = document.getElementById("f_materi");

    if (!formWrap || !openBtn || !grid) return;

    let editingId = null;      // null = tambah baru; angka = edit info foto
    let fotoRows = [];
    let currentImageData = ""; // dataURL base64 foto terkompresi (untuk unggah baru)

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }
    function formatTanggal(s) {
      if (!s) return "-";
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m) return s;
      return `${m[3]}/${m[2]}/${m[1]}`;
    }
    const fotoUrl = (f) => `/uploads/foto_kbm/${encodeURIComponent(f.file)}`;

    // ---------- Filter bulan & tahun ----------
    const monthSel = document.getElementById("fotoMonth");
    const yearSel = document.getElementById("fotoYear");

    function getFilteredFotos() {
      const month = monthSel ? monthSel.value : "";
      const year = yearSel ? yearSel.value : "";
      if (!month && !year) return fotoRows;
      return fotoRows.filter((r) => {
        const m = /^(\d{4})-(\d{2})/.exec(String(r.tanggal || ""));
        if (!m) return false;
        if (year && m[1] !== year) return false;
        if (month && m[2] !== month) return false;
        return true;
      });
    }
    function populateYears() {
      if (!yearSel) return;
      const cur = yearSel.value;
      const years = [...new Set(
        fotoRows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(cur)) yearSel.value = cur;
    }
    function applyFilter() { renderFotos(); }
    if (monthSel) monthSel.addEventListener("change", () => { pager.reset(); applyFilter(); });
    if (yearSel) yearSel.addEventListener("change", () => { pager.reset(); applyFilter(); });

    // Ambil gambar sebagai dataURL (fetch menyertakan cookie sesi)
    function toDataUrl(url) {
      return fetch(url)
        .then((res) => {
          if (!res.ok) throw new Error("Gagal memuat foto");
          return res.blob();
        })
        .then(
          (blob) =>
            new Promise((resolve, reject) => {
              const fr = new FileReader();
              fr.onload = () => resolve(fr.result);
              fr.onerror = () => reject(new Error("Gagal membaca foto"));
              fr.readAsDataURL(blob);
            })
        );
    }

    // ---------- Export PDF dokumentasi Foto KBM ----------
    // Mengikuti template "Dokumentasi Foto KBM": kop surat pemerintah + sekolah,
    // judul, periode, daftar foto, lalu blok tanda tangan dengan tanggal cetak.
    const pdfBtn = document.getElementById("btnExportFotoPdf");
    const BULAN_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
      "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

    function loadImage(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Gagal memuat gambar"));
        img.src = src;
      });
    }

    // Gambar apa pun -> JPEG (latar putih), aman untuk jsPDF
    function imageToJpeg(img, maxW, quality) {
      const scale = Math.min(1, maxW / img.width);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return { data: canvas.toDataURL("image/jpeg", quality), w: img.width, h: img.height };
    }

    function tanggalPanjang(s) {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
      if (!m) return String(s || "-");
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const hari = d.toLocaleDateString("id-ID", { weekday: "long" });
      return `${hari}, ${Number(m[3])} ${BULAN_ID[Number(m[2]) - 1]} ${m[1]}`;
    }

    async function exportFotosPdf() {
      const JsPDF = window.jspdf && window.jspdf.jsPDF;
      if (!JsPDF) {
        alert("Library PDF belum termuat. Muat ulang halaman.");
        return;
      }
      const rows = getFilteredFotos()
        .slice()
        .sort((a, b) => String(a.tanggal || "").localeCompare(String(b.tanggal || "")));
      if (!rows.length) {
        alert("Tidak ada data foto untuk diexport.");
        return;
      }

      // Data pendukung diambil dari profil pengguna
      let profil = null;
      try {
        const res = await fetch("/api/profile");
        if (res.status === 401) { location.replace("/"); return; }
        const data = await res.json();
        profil = data.data;
      } catch { /* ditangani di bawah */ }
      if (!profil || !profil.sekolah || !profil.nama_guru || !profil.nip ||
          !profil.nama_kepsek || !profil.nip_kepsek) {
        alert("Lengkapi Profil terlebih dahulu (menu Profil): sekolah, nama guru, NIP, nama dan NIP kepala sekolah.");
        location.hash = "#/profil";
        return;
      }

      const labelAsli = pdfBtn ? pdfBtn.textContent : "";
      if (pdfBtn) { pdfBtn.disabled = true; pdfBtn.textContent = "Menyiapkan PDF..."; }
      try {
        // Muat foto lebih dulu agar tata letak bisa dihitung
        const fotoData = await Promise.all(rows.map(async (r) => {
          try {
            return { r, img: await loadImage(await toDataUrl(fotoUrl(r))) };
          } catch {
            return { r, img: null };
          }
        }));

        // A4 landscape agar konten bisa disusun dua kolom
        const doc = new JsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
        const PW = 297, PH = 210, M = 12, CW = PW - 2 * M;
        let y = 8;

        // ---- Kop surat ----
        let logo = null;
        try {
          logo = imageToJpeg(await loadImage(await toDataUrl("assets/logo-simp.png")), 400, 0.92);
        } catch { /* logo opsional */ }
        if (logo) {
          const lh = 16;
          const lw = lh * logo.h / logo.w;
          doc.addImage(logo.data, "JPEG", M, 8, lw, lh);
        }
        doc.setTextColor(0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10.5);
        doc.text("PEMERINTAH PROVINSI KALIMANTAN SELATAN", PW / 2, 11, { align: "center" });
        doc.text("DINAS PENDIDIKAN DAN KEBUDAYAAN", PW / 2, 15.8, { align: "center" });
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(String(profil.sekolah).toUpperCase(), PW / 2, 21.2, { align: "center" });
        // Alamat sekolah di bawah nama sekolah (dari profil)
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(60);
        doc.splitTextToSize(String(profil.alamat || ""), CW - 80)
          .slice(0, 2)
          .forEach((ln, i) => doc.text(ln, PW / 2, 25.6 + i * 3.6, { align: "center" }));
        doc.setTextColor(0);
        doc.setDrawColor(0);
        doc.setLineWidth(0.7);
        doc.line(M, 33, PW - M, 33);
        doc.setLineWidth(0.25);
        doc.line(M, 34.1, PW - M, 34.1);

        // ---- Judul & periode ----
        y = 40;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text("DOKUMENTASI FOTO KBM", PW / 2, y, { align: "center" });
        y += 5.5;

        const months = [...new Set(rows
          .map((r) => (/^(\d{4})-(\d{2})/.exec(String(r.tanggal || "")) || []).slice(1).join("-"))
          .filter(Boolean))].sort();
        let periode = "";
        if (months.length === 1) {
          const [py, pm] = months[0].split("-");
          periode = `${BULAN_ID[Number(pm) - 1]} ${py}`;
        } else if (months.length > 1) {
          const [y1, m1] = months[0].split("-");
          const [y2, m2] = months[months.length - 1].split("-");
          periode = `${BULAN_ID[Number(m1) - 1]} ${y1} – ${BULAN_ID[Number(m2) - 1]} ${y2}`;
        }
        if (periode) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.text(periode, PW / 2, y, { align: "center" });
          y += 4.5;
        }
        y += 2;

        // Batasi teks ke sejumlah baris agar kartu tetap ringkas
        function clampLines(d, text, maxW, maxLines) {
          const lines = d.splitTextToSize(String(text), maxW);
          if (lines.length <= maxLines) return lines;
          const out = lines.slice(0, maxLines);
          out[maxLines - 1] = out[maxLines - 1].replace(/\s+\S*$/, "") + "…";
          return out;
        }

        // ---- Daftar foto: 2 kolom x 2 baris = 4 entri per halaman ----
        // Foto dibuat sebesar mungkin: teks berada di area tetap di atas
        // sehingga semua foto dalam satu baris sejajar rapi.
        const PER_PAGE = 4;
        const cardW = (CW - 6) / 2;
        const cardH = 52;
        const rowGap = 5;
        const TEXT_H = 16.5; // area teks tetap di tiap kartu
        let slot = 0;
        let rowY = y; // posisi baris pertama grid di halaman aktif

        fotoData.forEach(({ r, img }) => {
          if (slot === PER_PAGE) {
            doc.addPage();
            slot = 0;
            rowY = 20;
          }
          const col = slot % 2;
          const row = Math.floor(slot / 2);
          const x = M + col * (cardW + 6);
          const top = rowY + row * (cardH + rowGap);

          doc.setTextColor(0);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8);
          const judul = tanggalPanjang(r.tanggal) + (r.kegiatan ? " — " + r.kegiatan : "");
          clampLines(doc, judul, cardW, 2)
            .forEach((ln, i) => doc.text(ln, x, top + 3.5 + i * 3.8));

          const meta = [
            r.kelas ? `Kelas ${r.kelas}` : "",
            r.angkatan ? `Angkatan ${r.angkatan}` : "",
            r.mapel ? `Mapel ${r.mapel}` : "",
            r.materi ? `Materi ${r.materi}` : "",
          ].filter(Boolean).join(" · ");
          if (meta) {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(6.8);
            doc.setTextColor(90);
            clampLines(doc, meta, cardW, 1)
              .forEach((ln, i) => doc.text(ln, x, top + 9.2 + i * 3));
          }

          if (r.keterangan) {
            doc.setFont("helvetica", "italic");
            doc.setFontSize(6.8);
            doc.setTextColor(60);
            clampLines(doc, r.keterangan, cardW, 2)
              .forEach((ln, i) => doc.text(ln, x, top + 12.6 + i * 3.1));
          }

          if (img) {
            const py = top + TEXT_H;
            const maxH = cardH - TEXT_H - 1;
            const s = Math.min(cardW / img.width, maxH / img.height);
            const fw = img.width * s;
            const fh = img.height * s;
            const jp = imageToJpeg(img, 1100, 0.85);
            const ix = x + (cardW - fw) / 2;
            doc.addImage(jp.data, "JPEG", ix, py, fw, fh);
            doc.setDrawColor(190);
            doc.setLineWidth(0.2);
            doc.rect(ix, py, fw, fh);
          }
          slot++;
        });

        // ---- Tanda tangan ----
        let sy = rowY + Math.ceil(slot / 2) * (cardH + rowGap) + 2;
        if (sy + 34 > PH - 6) { doc.addPage(); sy = 20; }
        const tglCetak = new Date().toLocaleDateString("id-ID", {
          day: "numeric", month: "long", year: "numeric",
        });
        const leftX = M + 4, rightX = PW - M - 4;
        doc.setTextColor(0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.text("Mengetahui,", leftX, sy);
        doc.text(`Banjarmasin, ${tglCetak}`, rightX, sy, { align: "right" });
        sy += 4.8;
        doc.text("Kepala Sekolah", leftX, sy);
        doc.text("Guru Pengajar", rightX, sy, { align: "right" });
        sy += 13;

        doc.setFont("helvetica", "bold");
        const maxW = CW / 2 - 10;
        const kepsekLines = doc.splitTextToSize(String(profil.nama_kepsek), maxW);
        const guruLines = doc.splitTextToSize(String(profil.nama_guru), maxW);
        const nLines = Math.max(kepsekLines.length, guruLines.length);
        for (let i = 0; i < nLines; i++) {
          if (kepsekLines[i]) doc.text(kepsekLines[i], leftX, sy + i * 4.2);
          if (guruLines[i]) doc.text(guruLines[i], rightX, sy + i * 4.2, { align: "right" });
        }
        sy += (nLines - 1) * 4.2 + 4.4;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.text(`NIP. ${profil.nip_kepsek}`, leftX, sy);
        doc.text(`NIP. ${profil.nip}`, rightX, sy, { align: "right" });

        // ---- Nomor halaman ----
        const total = doc.getNumberOfPages();
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(120);
        for (let i = 1; i <= total; i++) {
          doc.setPage(i);
          doc.text(`Halaman ${i} dari ${total}`, PW - M, PH - 8, { align: "right" });
        }

        const d = new Date();
        const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        doc.save(`Dokumentasi_Foto_KBM_${stamp}.pdf`);
      } catch (err) {
        console.error(err);
        alert("Gagal membuat PDF. Coba lagi.");
      } finally {
        if (pdfBtn) { pdfBtn.disabled = false; pdfBtn.textContent = labelAsli; }
      }
    }
    if (pdfBtn) pdfBtn.addEventListener("click", exportFotosPdf);

    function openModal(title) {
      const titleEl = document.getElementById("fotoFormTitle");
      if (titleEl) titleEl.textContent = title;
      formWrap.classList.add("show");
      formWrap.setAttribute("aria-hidden", "false");
      if (formWrap.scrollIntoView) formWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function clearFormError() {
      if (formError) { formError.textContent = ""; formError.classList.remove("show"); }
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }
    function showFormError(msg) {
      if (!formError) return;
      formError.textContent = msg;
      formError.classList.add("show");
    }
    function setErr(name, msg) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const f = input.closest(".field");
      if (f) f.classList.add("invalid");
      const err = f ? f.querySelector(".error") : null;
      if (err) err.textContent = msg;
    }
    function resetForm() {
      form.reset();
      clearFormError();
      if (preview) { preview.style.display = "none"; preview.src = ""; }
      currentImageData = "";
    }
    function closeModal() {
      formWrap.classList.remove("show");
      formWrap.setAttribute("aria-hidden", "true");
      editingId = null;
      resetForm();
    }
    cancelBtn.addEventListener("click", closeModal);

    // Isi dropdown kelas dari master data siswa
    async function loadKelas() {
      if (!kelasSelect) return;
      try {
        const res = await fetch("/api/kelas");
        if (res.status === 401) return;
        const data = await res.json();
        const list = (data && data.data) || [];
        const cur = kelasSelect.value;
        kelasSelect.innerHTML =
          '<option value="">— Pilih Kelas —</option>' +
          list.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
        if (list.includes(cur)) kelasSelect.value = cur;
      } catch { /* abaikan */ }
    }

    // Isi dropdown Tahun Angkatan dari master data siswa (opsional difilter kelas)
    async function loadAngkatan(kelas, selected) {
      if (!angkatanSelect) return;
      try {
        const res = await fetch("/api/siswa");
        if (res.status === 401) return;
        const data = await res.json();
        const list = (data && data.data) || [];
        const years = [...new Set(
          list
            .filter((s) => !kelas || String(s.kelas) === String(kelas))
            .map((s) => String(s.tahun || "").trim())
            .filter(Boolean)
        )].sort((a, b) => b.localeCompare(a, "id", { numeric: true }));
        const cur = selected !== undefined ? selected : angkatanSelect.value;
        angkatanSelect.innerHTML = '<option value="">— Pilih Angkatan —</option>' +
          years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");
        if (cur && years.includes(cur)) angkatanSelect.value = cur;
      } catch { /* abaikan */ }
    }

    // Kompres foto di sisi klien agar payload kecil (maks 1280px, JPEG 0.8)
    function compressImage(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const MAX = 1280;
            let w = img.width, h = img.height;
            if (w > MAX || h > MAX) {
              const ratio = Math.min(MAX / w, MAX / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d").drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", 0.8));
          };
          img.onerror = () => reject(new Error("Gagal membaca gambar."));
          img.src = reader.result;
        };
        reader.onerror = () => reject(new Error("Gagal membaca file."));
        reader.readAsDataURL(file);
      });
    }

    // Pratinjau saat memilih file
    const MAX_FOTO_BYTES = 1024 * 1024; // batas ukuran foto: 1 MB
    if (fileInput) {
      fileInput.addEventListener("change", async function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) { currentImageData = ""; if (preview) preview.style.display = "none"; return; }
        if (file.size > MAX_FOTO_BYTES) {
          setErr("foto", "Ukuran foto maksimal 1 MB.");
          currentImageData = "";
          if (preview) preview.style.display = "none";
          fileInput.value = "";
          return;
        }
        try {
          currentImageData = await compressImage(file);
          if (preview) { preview.src = currentImageData; preview.style.display = "block"; }
        } catch (e) {
          setErr("foto", e.message);
        }
      });
    }

    // Tombol + Tambah Foto
    openBtn.addEventListener("click", function () {
      editingId = null;
      resetForm();
      if (fileInput) fileInput.value = "";
      submitBtn.textContent = "Simpan";
      loadKelas().then(() => loadAngkatan(""));
      loadMapelMaster().then(() => {
        fillMapelSelect(mapelSelect);
        fillMateriSelect(materiSelect, "");
      });
      openModal("Tambah Foto");
    });
    if (mapelSelect) mapelSelect.addEventListener("change", () => fillMateriSelect(materiSelect, mapelSelect.value));
    if (kelasSelect) kelasSelect.addEventListener("change", () => loadAngkatan(kelasSelect.value));

    // Simpan (tambah / edit)
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      clearFormError();
      const tanggal = form.tanggal.value.trim();
      const kelas = form.kelas.value;
      const angkatan = form.angkatan.value;
      const mapel = form.mapel.value.trim();
      const materi = form.materi.value.trim();
      const kegiatan = form.kegiatan.value.trim();
      const keterangan = form.keterangan.value.trim();

      let ok = true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) { setErr("tanggal", "Tanggal wajib diisi."); ok = false; }
      if (!kelas) { setErr("kelas", "Kelas wajib dipilih."); ok = false; }
      if (!angkatan) { setErr("angkatan", "Tahun Angkatan wajib dipilih."); ok = false; }
      if (!mapel) { setErr("mapel", "Mata Pelajaran wajib dipilih."); ok = false; }
      if (!materi) { setErr("materi", "Materi wajib dipilih."); ok = false; }
      if (!kegiatan) { setErr("kegiatan", "Kegiatan wajib diisi."); ok = false; }
      if (!editingId && !currentImageData) { setErr("foto", "Pilih file foto."); ok = false; }
      if (!ok) return;

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
      try {
        const url = editingId ? `/api/foto/${editingId}` : "/api/foto";
        const method = editingId ? "PUT" : "POST";
        const payload = { tanggal, kelas, angkatan, mapel, materi, kegiatan, keterangan };
        if (!editingId) payload.image = currentImageData;
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          closeModal();
          loadFotos();
          return;
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    });

    // Hapus foto
    async function deleteFoto(row) {
      if (!confirm("Hapus foto ini?")) return;
      try {
        const res = await fetch(`/api/foto/${row.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          closeViewer();
          loadFotos();
        } else {
          alert(data.message || "Gagal menghapus foto.");
        }
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }
    viewerDelete.addEventListener("click", function () {
      const row = fotoRows.find((r) => r.id === editingId);
      if (row) deleteFoto(row);
    });

    // Muat daftar foto
    async function loadFotos() {
      if (!grid) return;
      try {
        const res = await fetch("/api/foto");
        if (res.status === 401) { location.replace("/"); return; }
        const data = await res.json();
        fotoRows = (data && data.data) || [];
        populateYears();
        renderFotos();
      } catch {
        grid.innerHTML = '<p class="foto-empty">Gagal memuat foto.</p>';
      }
    }

    function renderFotos() {
      if (!grid) return;
      const rows = getFilteredFotos();
      if (!fotoRows.length) {
        grid.innerHTML = '<p class="foto-empty">Belum ada foto KBM. Klik "+ Tambah Foto" untuk menambah.</p>';
        pager.render(0);
        return;
      }
      if (!rows.length) {
        grid.innerHTML = '<p class="foto-empty">Tidak ada foto pada bulan/tahun terpilih.</p>';
        pager.render(0);
        return;
      }
      const view = pager.view(rows, !!((monthSel && monthSel.value) || (yearSel && yearSel.value)));
      grid.innerHTML = view.rows.map((r) => `
        <div class="foto-card" data-id="${r.id}">
          <img class="foto-thumb" src="${fotoUrl(r)}" alt="${escapeHtml(r.kegiatan || "Foto KBM")}" loading="lazy" />
          <div class="foto-caption">
            <div class="fc-title">${escapeHtml(r.kegiatan || "Tanpa kegiatan")}</div>
            <div class="fc-sub">${escapeHtml(r.tanggal || "")} · ${escapeHtml(r.kelas || "-")}</div>
          </div>
        </div>`).join("");

      grid.querySelectorAll(".foto-card").forEach((card) => {
        card.addEventListener("click", () => openViewer(Number(card.dataset.id)));
      });
    }

    // Popup lihat detail foto
    function openViewer(id) {
      const row = fotoRows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      viewerImg.src = fotoUrl(row);
      document.getElementById("vi_tanggal").textContent = formatTanggal(row.tanggal);
      document.getElementById("vi_kelas").textContent = row.kelas || "-";
      document.getElementById("vi_angkatan").textContent = row.angkatan || "-";
      document.getElementById("vi_mapel").textContent = row.mapel || "-";
      document.getElementById("vi_materi").textContent = row.materi || "-";
      document.getElementById("vi_kegiatan").textContent = row.kegiatan || "-";
      document.getElementById("vi_keterangan").textContent = row.keterangan || "-";
      viewer.classList.add("show");
      viewer.setAttribute("aria-hidden", "false");
    }
    function closeViewer() {
      viewer.classList.remove("show");
      viewer.setAttribute("aria-hidden", "true");
      editingId = null;
    }
    viewerClose.addEventListener("click", closeViewer);
    viewer.addEventListener("click", (e) => { if (e.target === viewer) closeViewer(); });

    // Edit info foto dari viewer (tanpa mengganti berkas)
    viewerEdit.addEventListener("click", function () {
      const row = fotoRows.find((r) => r.id === editingId);
      if (!row) return;
      closeViewer();
      editingId = row.id;
      resetForm();
      if (fileInput) fileInput.value = "";
      form.tanggal.value = row.tanggal || "";
      form.kegiatan.value = row.kegiatan || "";
      form.keterangan.value = row.keterangan || "";
      submitBtn.textContent = "Simpan Perubahan";
      loadKelas().then(() => { if (row.kelas) form.kelas.value = row.kelas; });
      loadAngkatan(row.kelas || "", row.angkatan || "");
      loadMapelMaster().then(() => {
        fillMapelSelect(mapelSelect, row.mapel || "");
        fillMateriSelect(materiSelect, row.mapel || "", row.materi || "");
      });
      openModal("Edit Foto");
    });

    loadFotos();
  }

  // ---------- Guru Wali (Penanganan Siswa) ----------
  function initPenanganan() {
    const formWrap = document.getElementById("penangananFormWrap");
    const openBtn = document.getElementById("btnAddPenanganan");
    const cancelBtn = document.getElementById("penangananCancel");
    const form = document.getElementById("penangananForm");
    const formError = document.getElementById("penangananFormError");
    const submitBtn = document.getElementById("penangananSubmit");
    const tbody = document.getElementById("penangananBody");
    const siswaInput = document.getElementById("p_siswa");
    const siswaList = document.getElementById("p_siswaList");
    const siswaChips = document.getElementById("p_siswaChips");
    const kelasInput = document.getElementById("p_kelas");
    const fileInput = document.getElementById("p_foto");
    const preview = document.getElementById("p_fotoPreview");
    const removeWrap = document.getElementById("p_fotoRemoveWrap");
    const removeCheck = document.getElementById("p_fotoRemove");
    const statusFilter = document.getElementById("penStatus");
    const monthSel = document.getElementById("penMonth");
    const yearSel = document.getElementById("penYear");
    const modalTitle = document.getElementById("penangananModalTitle");
    const pager = createPager("penangananPagination", renderRows);

    let rows = [];
    let editingId = null;      // null = tambah baru; angka = edit
    let currentImageData = ""; // data URL foto baru / pengganti
    let currentFile = "";      // nama berkas foto lama (mode edit)
    let studentList = [];      // daftar siswa (untuk pencarian)
    let studentMap = {};       // id siswa -> objek siswa
    let selectedSiswa = [];    // siswa terpilih (satu form bisa berisi lebih dari satu)

    const fotoUrl = (file) => `/uploads/penanganan/${encodeURIComponent(file)}`;


    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }
    function formatTanggal(s) {
      if (!s) return "-";
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m) return s;
      return `${m[3]}/${m[2]}/${m[1]}`;
    }

    // Daftar siswa pada satu catatan: kolom detail (JSON) atau baris lama.
    function detailSiswa(r) {
      let d = [];
      try { d = r && r.detail ? JSON.parse(r.detail) : []; } catch { d = []; }
      if (Array.isArray(d) && d.length) return d;
      return [{ siswa_id: r && r.siswa_id, nama: (r && r.nama) || "", kelas: (r && r.kelas) || "" }];
    }

    function setErr(name, msg) {
      const el = document.getElementById("err_p_" + name);
      if (el) el.textContent = msg;
      const field = el ? el.closest(".field") : null;
      if (field) field.classList.toggle("invalid", !!msg);
    }
    function clearFormError() {
      if (formError) { formError.textContent = ""; formError.classList.remove("show"); }
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }
    function showFormError(msg) {
      if (formError) { formError.textContent = msg; formError.classList.add("show"); }
    }

    // Kompres foto (sama seperti Foto KBM): maks 1280px, JPEG 0.8
    function compressPhoto(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const MAX = 1280;
            let w = img.width, h = img.height;
            if (w > MAX || h > MAX) {
              const ratio = Math.min(MAX / w, MAX / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d").drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", 0.8));
          };
          img.onerror = () => reject(new Error("Gagal membaca gambar."));
          img.src = reader.result;
        };
        reader.onerror = () => reject(new Error("Gagal membaca file."));
        reader.readAsDataURL(file);
      });
    }

    // ---------- Filter ----------
    function getFiltered() {
      const st = statusFilter ? statusFilter.value : "";
      const month = monthSel ? monthSel.value : "";
      const year = yearSel ? yearSel.value : "";
      return rows.filter((r) => {
        if (st && r.status !== st) return false;
        if (month || year) {
          const m = /^(\d{4})-(\d{2})/.exec(String(r.tanggal || ""));
          if (!m) return false;
          if (year && m[1] !== year) return false;
          if (month && m[2] !== month) return false;
        }
        return true;
      });
    }

    // Isi dropdown tahun dari tahun yang ada pada data penanganan
    function populateYears() {
      if (!yearSel) return;
      const cur = yearSel.value;
      const years = [...new Set(
        rows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(cur)) yearSel.value = cur;
    }

    function chipClass(status) {
      const s = String(status || "");
      if (s === "Selesai") return "done";
      if (s === "Eskalasi Wali Kelas") return "eskalasi";
      if (s === "Rujukan BK") return "bk";
      if (s === "Panggilan Orang Tua") return "ortu";
      return "monitor";
    }

    function renderRows() {
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="12" class="empty-row">Belum ada data penanganan. Klik "+ Tambah".</td></tr>';
        pager.render(0);
        return;
      }
      const list = getFiltered();
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="12" class="empty-row">Tidak ada data sesuai filter.</td></tr>';
        pager.render(0);
        return;
      }
      const view = pager.view(list, !!((statusFilter && statusFilter.value) || (monthSel && monthSel.value) || (yearSel && yearSel.value)));
      tbody.innerHTML = view.rows
        .map((r, i) => {
          const siswa = detailSiswa(r);
          const namaList = siswa.map((s) => escapeHtml(s.nama)).join("<br>");
          const kelasList = [...new Set(siswa.map((s) => s.kelas).filter(Boolean))]
            .map((k) => escapeHtml(k))
            .join("<br>");
          return `<tr>
            <td>${view.offset + i + 1}</td>
            <td>${formatTanggal(r.tanggal)}</td>
            <td>${namaList}</td>
            <td>${kelasList}</td>
            <td>${escapeHtml(r.aspek || "")}</td>
            <td>${escapeHtml(r.permasalahan || "")}</td>
            <td>${escapeHtml(r.arahan || "")}</td>
            <td>${r.batas_waktu ? formatTanggal(r.batas_waktu) : ""}</td>
            <td><span class="chip chip-${chipClass(r.status)}">${escapeHtml(r.status)}</span></td>
            <td>${escapeHtml(r.koordinasi || "")}</td>
            <td>${escapeHtml(r.keterangan || "")}</td>
            <td class="cell-actions">
              <button class="btn-edit" data-edit="${r.id}" title="Edit">✏️</button>
              <button class="btn-delete" data-del="${r.id}" title="Hapus">🗑️</button>
            </td>
          </tr>`;
        })
        .join("");
      tbody.querySelectorAll("[data-edit]").forEach((b) =>
        b.addEventListener("click", () => openEdit(Number(b.dataset.edit))));
      tbody.querySelectorAll("[data-del]").forEach((b) =>
        b.addEventListener("click", () => deleteRow(Number(b.dataset.del))));
    }

    // ---------- Data ----------
    function loadStudents() {
      return fetch("/api/siswa")
        .then((r) => r.json())
        .then((d) => {
          const list = (d && d.data) || [];
          studentList = list;
          studentMap = {};
          list.forEach((s) => { studentMap[s.id] = s; });
        })
        .catch(() => {});
    }

    // ---------- Pencarian siswa (autocomplete) ----------
    function searchStudents(q) {
      const query = (q || "").trim().toLowerCase();
      if (!query) return [];
      return studentList
        .filter((s) => {
          const hay = `${s.nama || ""} ${s.nis || ""} ${s.kelas || ""}`.toLowerCase();
          return hay.includes(query);
        })
        .slice(0, 12);
    }

    function hideSuggestions() {
      if (siswaList) { siswaList.innerHTML = ""; siswaList.style.display = "none"; }
    }

    function renderSuggestions() {
      if (!siswaList) return;
      const q = siswaInput.value;
      const matches = searchStudents(q);
      if (!q.trim() || !matches.length) { hideSuggestions(); return; }
      siswaList.innerHTML = matches
        .map((s) => {
          const meta = [s.kelas, s.nis].filter(Boolean).map((x) => escapeHtml(x)).join(" · ");
          return `<div class="autocomplete-item" data-id="${s.id}" role="option">
            <span>${escapeHtml(s.nama)}</span>
            <span class="autocomplete-meta">${meta}</span>
          </div>`;
        })
        .join("");
      siswaList.style.display = "block";
      siswaList.querySelectorAll(".autocomplete-item").forEach((item) => {
        item.addEventListener("mousedown", (e) => {
          e.preventDefault(); // cegah blur sebelum klik
          selectStudent(Number(item.dataset.id));
        });
      });
    }

    function selectStudent(id) {
      const s = studentMap[id];
      if (!s) return;
      const entry = { id: s.id, nama: s.nama, kelas: s.kelas || "" };
      if (!selectedSiswa.some((x) => x.id === entry.id)) selectedSiswa.push(entry);
      siswaInput.value = "";
      renderSiswaChips();
      hideSuggestions();
      setErr("siswa_id", "");
    }

    function renderSiswaChips() {
      if (siswaChips) {
        siswaChips.innerHTML = selectedSiswa
          .map((s, i) => `<span class="siswa-chip">
            ${escapeHtml(s.nama)}${s.kelas ? ` <small>(${escapeHtml(s.kelas)})</small>` : ""}
            <button type="button" data-idx="${i}" aria-label="Hapus ${escapeHtml(s.nama)}">×</button>
          </span>`)
          .join("");
        siswaChips.querySelectorAll("[data-idx]").forEach((b) =>
          b.addEventListener("click", () => {
            selectedSiswa.splice(Number(b.dataset.idx), 1);
            renderSiswaChips();
          }));
      }
      const kelasUniq = [...new Set(selectedSiswa.map((s) => s.kelas).filter(Boolean))];
      kelasInput.value = kelasUniq.join(", ");
    }

    function onSiswaInput() {
      setErr("siswa_id", "");
      renderSuggestions();
    }

    function loadRows() {
      return fetch("/api/penanganan")
        .then((r) => r.json())
        .then((d) => { rows = (d && d.data) || []; populateYears(); renderRows(); })
        .catch(() => {
          tbody.innerHTML = '<tr><td colspan="12" class="empty-row">Gagal memuat data.</td></tr>';
        });
    }

    // ---------- Form inline ----------
    function openModal() {
      formWrap.classList.add("show");
      formWrap.setAttribute("aria-hidden", "false");
      if (formWrap.scrollIntoView) formWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function resetForm() {
      form.reset();
      clearFormError();
      editingId = null;
      currentImageData = "";
      currentFile = "";
      selectedSiswa = [];
      if (siswaInput) siswaInput.value = "";
      renderSiswaChips();
      hideSuggestions();
      if (preview) { preview.style.display = "none"; preview.removeAttribute("src"); }
      if (removeWrap) removeWrap.hidden = true;
      if (removeCheck) removeCheck.checked = false;
      submitBtn.textContent = "Simpan";
      if (modalTitle) modalTitle.textContent = "Tambah Penanganan";
    }
    function closeModal() {
      formWrap.classList.remove("show");
      formWrap.setAttribute("aria-hidden", "true");
      resetForm();
    }
    function openEdit(id) {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      currentFile = row.file || "";
      currentImageData = "";
      selectedSiswa = [];
      form.reset();
      clearFormError();
      form.tanggal.value = row.tanggal || "";
      form.batas_waktu.value = row.batas_waktu || "";
      form.aspek.value = row.aspek || "";
      form.permasalahan.value = row.permasalahan || "";
      form.arahan.value = row.arahan || "";
      form.status.value = row.status || "Pemantauan";
      form.koordinasi.value = row.koordinasi || "";
      form.keterangan.value = row.keterangan || "";
      if (preview) { preview.style.display = "none"; preview.removeAttribute("src"); }
      if (removeWrap) removeWrap.hidden = !currentFile;
      if (removeCheck) removeCheck.checked = false;
      submitBtn.textContent = "Simpan Perubahan";
      if (modalTitle) modalTitle.textContent = "Edit Penanganan";
      // Isi siswa dari master data, lalu tampilkan kelas otomatis
      loadStudents().then(() => {
        selectedSiswa = detailSiswa(row).map((s) => {
          const master = s.siswa_id != null ? studentMap[s.siswa_id] : null;
          return {
            id: s.siswa_id ?? null,
            nama: (master && master.nama) || s.nama || "",
            kelas: (master && master.kelas) || s.kelas || "",
          };
        });
        renderSiswaChips();
      });
      openModal();
    }

    // ---------- Simpan ----------
    async function submitHandler(e) {
      e.preventDefault();
      clearFormError();
      const tanggal = form.tanggal.value.trim();
      const siswa_ids = selectedSiswa.map((s) => s.id).filter((v) => v != null);
      const aspek = form.aspek.value.trim();
      const permasalahan = form.permasalahan.value.trim();
      const arahan = form.arahan.value.trim();
      const batas_waktu = form.batas_waktu.value.trim();
      const status = form.status.value;
      const koordinasi = form.koordinasi.value;
      const keterangan = form.keterangan.value.trim();

      let ok = true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) { setErr("tanggal", "Tanggal wajib diisi."); ok = false; }
      if (!siswa_ids.length) { setErr("siswa_id", "Pilih minimal satu siswa."); ok = false; }
      if (!permasalahan) { setErr("permasalahan", "Permasalahan wajib diisi."); ok = false; }
      if (!ok) return;

      const payload = { tanggal, siswa_ids, aspek, permasalahan, arahan, batas_waktu, status, koordinasi, keterangan };
      if (currentImageData) payload.image = currentImageData;
      if (editingId && removeCheck && removeCheck.checked) payload.removeImage = true;

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
      try {
        const url = editingId ? `/api/penanganan/${editingId}` : "/api/penanganan";
        const method = editingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) { closeModal(); loadRows(); return; }
        if (data.fieldErrors) {
          Object.keys(data.fieldErrors).forEach((k) => setErr(k, data.fieldErrors[k]));
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    }

    async function deleteRow(id) {
      if (!confirm("Hapus data penanganan ini?")) return;
      try {
        const res = await fetch(`/api/penanganan/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) loadRows();
        else alert(data.message || "Gagal menghapus data.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    // Export PDF Guru Wali (kartu berfoto)
    const pdfBtn = document.getElementById("btnExportPenangananPdf");
    async function exportPenangananPdf() {
      const list = getFiltered();
      await exportPdfKartu({
        judul: "CATATAN GURU WALI / PENANGANAN SISWA",
        filePrefix: "guru_wali",
        periode: "",
        entri: list.map((r) => ({
          judul: `${formatTanggal(r.tanggal)} · ${detailSiswa(r).map((s) => s.nama).join(", ")}`,
          meta: [
            r.aspek ? `Aspek: ${r.aspek}` : "",
            r.status ? `Status: ${r.status}` : "",
            r.batas_waktu ? `Batas: ${formatTanggal(r.batas_waktu)}` : "",
          ].filter(Boolean).join(" · "),
          isi: [
            r.permasalahan ? `Masalah: ${r.permasalahan}` : "",
            r.arahan ? `Arahan: ${r.arahan}` : "",
            r.keterangan ? `Ket: ${r.keterangan}` : "",
          ].filter(Boolean).join(" "),
          foto: r.file ? fotoUrl(r.file) : null,
        })),
      });
    }
    if (pdfBtn) pdfBtn.addEventListener("click", exportPenangananPdf);

    // ---------- Listener ----------
    if (openBtn) {
      openBtn.addEventListener("click", () => {
        resetForm();
        loadStudents();
        openModal();
      });
    }
    if (cancelBtn) cancelBtn.addEventListener("click", closeModal);
    if (siswaInput) {
      siswaInput.addEventListener("input", onSiswaInput);
      siswaInput.addEventListener("focus", renderSuggestions);
      siswaInput.addEventListener("blur", () => setTimeout(hideSuggestions, 150));
      siswaInput.addEventListener("keydown", (e) => {
        const items = siswaList ? siswaList.querySelectorAll(".autocomplete-item") : [];
        if (e.key === "Enter" && items.length) {
          e.preventDefault();
          selectStudent(Number(items[0].dataset.id));
        } else if (e.key === "Escape") {
          hideSuggestions();
        }
      });
    }
    if (fileInput) {
      fileInput.addEventListener("change", async function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) { currentImageData = ""; if (preview) preview.style.display = "none"; return; }
        if (file.size > 1024 * 1024) {
          setErr("foto", "Ukuran foto maksimal 1 MB.");
          currentImageData = "";
          if (preview) preview.style.display = "none";
          fileInput.value = "";
          return;
        }
        try {
          currentImageData = await compressPhoto(file);
          if (preview) { preview.src = currentImageData; preview.style.display = "block"; }
        } catch (e) {
          setErr("foto", e.message);
        }
      });
    }
    form.addEventListener("submit", submitHandler);
    if (statusFilter) statusFilter.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (monthSel) monthSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (yearSel) yearSel.addEventListener("change", () => { pager.reset(); renderRows(); });

    loadRows();
  }

  // ---------- Budaya Positif ----------
  function initBudayaPositif() {
    const formWrap = document.getElementById("budayaFormWrap");
    const openBtn = document.getElementById("btnAddBudaya");
    const cancelBtn = document.getElementById("budayaCancel");
    const form = document.getElementById("budayaForm");
    const formError = document.getElementById("budayaFormError");
    const submitBtn = document.getElementById("budayaSubmit");
    const grid = document.getElementById("budayaGrid");
    const viewer = document.getElementById("budayaViewer");
    const viewerClose = document.getElementById("budayaViewerClose");
    const viewerImg = document.getElementById("budayaViewerImg");
    const viewerEdit = document.getElementById("budayaViewerEdit");
    const viewerDelete = document.getElementById("budayaViewerDelete");
    const kelasSelect = document.getElementById("bp_kelas");
    const angkatanSelect = document.getElementById("bp_angkatan");
    const fileInput = document.getElementById("bp_foto");
    const preview = document.getElementById("bp_fotoPreview");
    const monthSel = document.getElementById("bpMonth");
    const yearSel = document.getElementById("bpYear");
    const modalTitle = document.getElementById("budayaModalTitle");
    const pager = createPager("budayaPagination", renderRows);

    let rows = [];
    let editingId = null;
    let currentImageData = "";
    let currentFile = "";

    const fotoUrl = (file) => `/uploads/budaya_positif/${encodeURIComponent(file)}`;

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }
    function formatTanggal(s) {
      if (!s) return "-";
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m) return s;
      return `${m[3]}/${m[2]}/${m[1]}`;
    }
    function setErr(name, msg) {
      const el = document.getElementById("err_bp_" + name);
      if (el) el.textContent = msg;
      const field = el ? el.closest(".field") : null;
      if (field) field.classList.toggle("invalid", !!msg);
    }
    function clearFormError() {
      if (formError) { formError.textContent = ""; formError.classList.remove("show"); }
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }
    function showFormError(msg) {
      if (formError) { formError.textContent = msg; formError.classList.add("show"); }
    }

    // Kompres foto: maks 1280px, JPEG 0.8
    function compressPhoto(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const MAX = 1280;
            let w = img.width, h = img.height;
            if (w > MAX || h > MAX) {
              const ratio = Math.min(MAX / w, MAX / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d").drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", 0.8));
          };
          img.onerror = () => reject(new Error("Gagal membaca gambar."));
          img.src = reader.result;
        };
        reader.onerror = () => reject(new Error("Gagal membaca file."));
        reader.readAsDataURL(file);
      });
    }

    function getFiltered() {
      const month = monthSel ? monthSel.value : "";
      const year = yearSel ? yearSel.value : "";
      if (!month && !year) return rows;
      return rows.filter((r) => {
        const m = /^(\d{4})-(\d{2})/.exec(String(r.tanggal || ""));
        if (!m) return false;
        if (year && m[1] !== year) return false;
        if (month && m[2] !== month) return false;
        return true;
      });
    }

    function populateYears() {
      if (!yearSel) return;
      const cur = yearSel.value;
      const years = [...new Set(
        rows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(cur)) yearSel.value = cur;
    }

    function renderRows() {
      if (!grid) return;
      if (!rows.length) {
        grid.innerHTML = '<p class="foto-empty">Belum ada data Budaya Positif. Klik "+ Tambah" untuk menambah.</p>';
        pager.render(0);
        return;
      }
      const list = getFiltered();
      if (!list.length) {
        grid.innerHTML = '<p class="foto-empty">Tidak ada data sesuai pencarian.</p>';
        pager.render(0);
        return;
      }
      const view = pager.view(list, !!((monthSel && monthSel.value) || (yearSel && yearSel.value)));
      grid.innerHTML = view.rows.map((r) => {
        const thumb = r.file
          ? `<img class="foto-thumb" src="${fotoUrl(r.file)}" alt="${escapeHtml(r.kegiatan || "Budaya Positif")}" loading="lazy" />`
          : `<div class="foto-thumb bp-noimg">Tanpa foto</div>`;
        return `<div class="foto-card" data-id="${r.id}">
          ${thumb}
          <div class="foto-caption">
            <div class="fc-title">${escapeHtml(r.kegiatan || "Tanpa kegiatan")}</div>
            <div class="fc-sub">${formatTanggal(r.tanggal)} · ${escapeHtml(r.kelas || "-")}</div>
          </div>
        </div>`;
      }).join("");

      grid.querySelectorAll(".foto-card").forEach((card) => {
        card.addEventListener("click", () => openViewer(Number(card.dataset.id)));
      });
    }

    // Popup lihat detail
    function openViewer(id) {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      if (row.file) {
        viewerImg.src = fotoUrl(row.file);
        viewerImg.style.display = "block";
      } else {
        viewerImg.removeAttribute("src");
        viewerImg.style.display = "none";
      }
      document.getElementById("bvi_tanggal").textContent = formatTanggal(row.tanggal);
      document.getElementById("bvi_kelas").textContent = row.kelas || "-";
      document.getElementById("bvi_angkatan").textContent = row.angkatan || "-";
      document.getElementById("bvi_kegiatan").textContent = row.kegiatan || "-";
      document.getElementById("bvi_keterangan").textContent = row.keterangan || "-";
      viewer.classList.add("show");
      viewer.setAttribute("aria-hidden", "false");
    }
    function closeViewer() {
      viewer.classList.remove("show");
      viewer.setAttribute("aria-hidden", "true");
      editingId = null;
    }

    function loadKelas() {
      return fetch("/api/kelas")
        .then((r) => r.json())
        .then((d) => {
          const list = (d && d.data) || [];
          const cur = kelasSelect.value;
          kelasSelect.innerHTML = '<option value="">— Pilih Kelas —</option>' +
            list.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
          if (list.includes(cur)) kelasSelect.value = cur;
        })
        .catch(() => {});
    }

    // Isi dropdown Tahun Angkatan dari master data siswa (opsional difilter kelas)
    async function loadAngkatan(kelas, selected) {
      if (!angkatanSelect) return;
      try {
        const res = await fetch("/api/siswa");
        if (res.status === 401) return;
        const data = await res.json();
        const list = (data && data.data) || [];
        const years = [...new Set(
          list
            .filter((s) => !kelas || String(s.kelas) === String(kelas))
            .map((s) => String(s.tahun || "").trim())
            .filter(Boolean)
        )].sort((a, b) => b.localeCompare(a, "id", { numeric: true }));
        const cur = selected !== undefined ? selected : angkatanSelect.value;
        angkatanSelect.innerHTML = '<option value="">— Pilih Angkatan —</option>' +
          years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");
        if (cur && years.includes(cur)) angkatanSelect.value = cur;
      } catch { /* abaikan */ }
    }

    function loadRows() {
      return fetch("/api/budaya-positif")
        .then((r) => r.json())
        .then((d) => { rows = (d && d.data) || []; populateYears(); renderRows(); })
        .catch(() => {
          if (grid) grid.innerHTML = '<p class="foto-empty">Gagal memuat data.</p>';
        });
    }

    function openModal() {
      formWrap.classList.add("show");
      formWrap.setAttribute("aria-hidden", "false");
      if (formWrap.scrollIntoView) formWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function resetForm() {
      form.reset();
      clearFormError();
      editingId = null;
      currentImageData = "";
      currentFile = "";
      if (preview) { preview.style.display = "none"; preview.removeAttribute("src"); }
      submitBtn.textContent = "Simpan";
      if (modalTitle) modalTitle.textContent = "Tambah Budaya Positif";
    }
    function closeModal() {
      formWrap.classList.remove("show");
      formWrap.setAttribute("aria-hidden", "true");
      resetForm();
    }
    function openEdit(id) {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      currentFile = row.file || "";
      currentImageData = "";
      form.reset();
      clearFormError();
      form.tanggal.value = row.tanggal || "";
      form.kegiatan.value = row.kegiatan || "";
      form.keterangan.value = row.keterangan || "";
      if (preview) { preview.style.display = "none"; preview.removeAttribute("src"); }
      submitBtn.textContent = "Simpan Perubahan";
      if (modalTitle) modalTitle.textContent = "Edit Budaya Positif";
      loadKelas().then(() => {
        kelasSelect.value = row.kelas || "";
        return loadAngkatan(row.kelas || "", row.angkatan || "");
      });
      openModal();
    }

    async function submitHandler(e) {
      e.preventDefault();
      clearFormError();
      const tanggal = form.tanggal.value.trim();
      const kelas = form.kelas.value;
      const angkatan = form.angkatan.value;
      const kegiatan = form.kegiatan.value.trim();
      const keterangan = form.keterangan.value.trim();

      let ok = true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) { setErr("tanggal", "Tanggal wajib diisi."); ok = false; }
      if (!kelas) { setErr("kelas", "Kelas wajib dipilih."); ok = false; }
      if (!angkatan) { setErr("angkatan", "Tahun Angkatan wajib dipilih."); ok = false; }
      if (!kegiatan) { setErr("kegiatan", "Kegiatan wajib diisi."); ok = false; }
      // Foto wajib: butuh foto baru, atau (saat edit) masih ada foto lama
      if (!currentImageData && !currentFile) { setErr("foto", "Foto wajib diunggah."); ok = false; }
      if (!ok) return;

      const payload = { tanggal, kelas, angkatan, kegiatan, keterangan };
      if (currentImageData) payload.image = currentImageData;

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
      try {
        const url = editingId ? `/api/budaya-positif/${editingId}` : "/api/budaya-positif";
        const method = editingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) { closeModal(); loadRows(); return; }
        if (data.fieldErrors) {
          Object.keys(data.fieldErrors).forEach((k) => setErr(k, data.fieldErrors[k]));
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    }

    async function deleteRow(id) {
      if (!confirm("Hapus data ini?")) return;
      try {
        const res = await fetch(`/api/budaya-positif/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) { closeViewer(); loadRows(); }
        else alert(data.message || "Gagal menghapus data.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    // Export PDF Budaya Positif (kartu berfoto)
    const pdfBtn = document.getElementById("btnExportBudayaPdf");
    async function exportBudayaPdf() {
      const list = getFiltered();
      await exportPdfKartu({
        judul: "DOKUMENTASI BUDAYA POSITIF",
        filePrefix: "budaya_positif",
        periode: periodeDariFilter(
          document.getElementById("bpMonth"),
          document.getElementById("bpYear")
        ),
        entri: list.map((r) => ({
          judul: `${formatTanggal(r.tanggal)} · ${r.kelas || ""}`,
          meta: r.angkatan ? `Angkatan ${r.angkatan}` : "",
          isi: [r.kegiatan || "", r.keterangan || ""].filter(Boolean).join(" - "),
          foto: r.file ? fotoUrl(r.file) : null,
        })),
      });
    }
    if (pdfBtn) pdfBtn.addEventListener("click", exportBudayaPdf);

    // ---------- Listener ----------
    if (openBtn) {
      openBtn.addEventListener("click", () => {
        resetForm();
        loadKelas().then(() => loadAngkatan(""));
        openModal();
      });
    }
    if (kelasSelect) kelasSelect.addEventListener("change", () => loadAngkatan(kelasSelect.value));
    if (cancelBtn) cancelBtn.addEventListener("click", closeModal);
    if (fileInput) {
      fileInput.addEventListener("change", async function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) { currentImageData = ""; if (preview) preview.style.display = "none"; return; }
        if (file.size > 1024 * 1024) {
          setErr("foto", "Ukuran foto maksimal 1 MB.");
          currentImageData = "";
          if (preview) preview.style.display = "none";
          fileInput.value = "";
          return;
        }
        try {
          currentImageData = await compressPhoto(file);
          if (preview) { preview.src = currentImageData; preview.style.display = "block"; }
        } catch (e) {
          setErr("foto", e.message);
        }
      });
    }
    form.addEventListener("submit", submitHandler);
    if (monthSel) monthSel.addEventListener("change", renderRows);
    if (yearSel) yearSel.addEventListener("change", renderRows);
    // Viewer
    viewerClose.addEventListener("click", closeViewer);
    viewer.addEventListener("click", (e) => { if (e.target === viewer) closeViewer(); });
    viewerEdit.addEventListener("click", function () {
      const row = rows.find((r) => r.id === editingId);
      if (!row) return;
      closeViewer();
      openEdit(row.id);
    });
    viewerDelete.addEventListener("click", function () {
      if (editingId) deleteRow(editingId);
    });

    loadRows();
  }

  // ---------- Nilai ----------
  function initNilai() {
    const formWrap = document.getElementById("nilaiFormWrap");
    const openBtn = document.getElementById("btnAddNilai");
    const cancelBtn = document.getElementById("nilaiCancel");
    const form = document.getElementById("nilaiForm");
    const formError = document.getElementById("nilaiFormError");
    const submitBtn = document.getElementById("nilaiSubmit");
    const tbody = document.getElementById("nilaiBody");
    const kelasSelect = document.getElementById("n_kelas");
    const angkatanSelect = document.getElementById("n_angkatan");
    const mapelInput = document.getElementById("n_mapel");
    const materiInput = document.getElementById("n_materi");
    const mapelListEl = document.getElementById("n_mapel_list");
    const materiListEl = document.getElementById("n_materi_list");

    // Mapel & Materi berupa input pencarian (datalist), bukan dropdown.
    function isiMapelDatalist(selected) {
      if (!mapelListEl) return;
      mapelListEl.innerHTML = (mapelMasterCache || [])
        .map((m) => `<option value="${escapeAttr(m.nama)}"></option>`)
        .join("");
      if (selected != null) mapelInput.value = selected;
    }
    function isiMateriDatalist(mapelNama, selected) {
      if (!materiListEl) return;
      const m = (mapelMasterCache || []).find((x) => x.nama === mapelNama);
      materiListEl.innerHTML = ((m && m.materi) || [])
        .map((x) => `<option value="${escapeAttr(x.nama)}"></option>`)
        .join("");
      if (selected != null) materiInput.value = selected;
    }
    const siswaListEl = document.getElementById("nilaiSiswaList");
    const terisiEl = document.getElementById("nilaiTerisi");
    const rataEl = document.getElementById("nilaiRata");
    const monthSel = document.getElementById("nilaiMonth");
    const yearSel = document.getElementById("nilaiYear");
    const exportBtn = document.getElementById("btnExportNilai");
    const modalTitle = document.getElementById("nilaiModalTitle");
    const viewer = document.getElementById("nilaiViewer");
    const viewerClose = document.getElementById("nilaiViewerClose");
    const pager = createPager("nilaiPagination", renderRows);

    let rows = [];
    let editingId = null;
    let detailRows = []; // [{ siswa_id, nama, skor }] untuk kelas terpilih

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }
    function formatTanggal(s) {
      if (!s) return "-";
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m) return s;
      return `${m[3]}/${m[2]}/${m[1]}`;
    }
    function setErr(name, msg) {
      const el = document.getElementById("err_n_" + name);
      if (el) el.textContent = msg;
      const field = el ? el.closest(".field") : null;
      if (field) field.classList.toggle("invalid", !!msg);
    }
    function clearFormError() {
      if (formError) { formError.textContent = ""; formError.classList.remove("show"); }
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }
    function showFormError(msg) {
      if (formError) { formError.textContent = msg; formError.classList.add("show"); }
    }

    function getFiltered() {
      const month = monthSel ? monthSel.value : "";
      const year = yearSel ? yearSel.value : "";
      if (!month && !year) return rows;
      return rows.filter((r) => {
        const m = /^(\d{4})-(\d{2})/.exec(String(r.tanggal || ""));
        if (!m) return false;
        if (year && m[1] !== year) return false;
        if (month && m[2] !== month) return false;
        return true;
      });
    }

    function populateYears() {
      if (!yearSel) return;
      const cur = yearSel.value;
      const years = [...new Set(
        rows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(cur)) yearSel.value = cur;
    }

    function renderRows() {
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-row">Belum ada data nilai. Klik "+ Tambah".</td></tr>';
        pager.render(0);
        return;
      }
      const list = getFiltered();
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-row">Tidak ada data sesuai pencarian.</td></tr>';
        pager.render(0);
        return;
      }
      const view = pager.view(list, !!((monthSel && monthSel.value) || (yearSel && yearSel.value)));
      tbody.innerHTML = view.rows.map((r, i) => `<tr>
        <td>${view.offset + i + 1}</td>
        <td>${formatTanggal(r.tanggal)}</td>
        <td>${escapeHtml(r.kelas)}</td>
        <td>${escapeHtml(r.mapel)}</td>
        <td>${escapeHtml(r.materi || "-")}</td>
        <td>${escapeHtml(r.jenis)}</td>
        <td>${r.terisi}</td>
        <td>${Number(r.rata_rata).toFixed(2)}</td>
        <td class="cell-actions">
          <button class="btn-view" data-view="${r.id}" title="Lihat" aria-label="Lihat">👁️</button>
          <button class="btn-edit" data-edit="${r.id}" title="Edit" aria-label="Edit">✏️</button>
          <button class="btn-delete" data-del="${r.id}" title="Hapus" aria-label="Hapus">🗑️</button>
        </td>
      </tr>`).join("");
      tbody.querySelectorAll("[data-view]").forEach((b) =>
        b.addEventListener("click", () => openViewer(Number(b.dataset.view))));
      tbody.querySelectorAll("[data-edit]").forEach((b) =>
        b.addEventListener("click", () => openEdit(Number(b.dataset.edit))));
      tbody.querySelectorAll("[data-del]").forEach((b) =>
        b.addEventListener("click", () => deleteRow(Number(b.dataset.del))));
    }

    function loadKelas() {
      return fetch("/api/kelas")
        .then((r) => r.json())
        .then((d) => {
          const list = (d && d.data) || [];
          const cur = kelasSelect.value;
          kelasSelect.innerHTML = '<option value="">— Pilih Kelas —</option>' +
            list.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
          if (list.includes(cur)) kelasSelect.value = cur;
        })
        .catch(() => {});
    }

    // Muat siswa pada kelas terpilih, lalu tampilkan input nilai.
    // savedDetail: detail tersimpan (saat edit) untuk mengisi nilai otomatis.
    // Isi pilihan Tahun Angkatan dari data siswa pada kelas terpilih
    function populateAngkatan(list) {
      if (!angkatanSelect) return;
      const cur = angkatanSelect.value;
      const years = [...new Set(
        list.map((s) => String(s.tahun || "").trim()).filter(Boolean)
      )].sort((a, b) => b.localeCompare(a, "id", { numeric: true }));
      angkatanSelect.innerHTML = '<option value="">Semua Angkatan</option>' +
        years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");
      if (years.includes(cur)) angkatanSelect.value = cur;
    }

    function loadSiswaKelas(kelas, savedDetail, keepMissing = true) {
      if (!siswaListEl) return Promise.resolve();
      if (!kelas) {
        detailRows = [];
        siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Pilih kelas untuk menampilkan daftar siswa.</p>';
        populateAngkatan([]);
        recomputeSummary();
        return Promise.resolve();
      }
      const saved = Array.isArray(savedDetail) ? savedDetail : [];
      const scoreOf = (s) => {
        const hit = saved.find(
          (d) => (d.siswa_id && s.id && Number(d.siswa_id) === Number(s.id)) ||
                 (d.nama && String(d.nama) === String(s.nama))
        );
        return hit && hit.skor !== null && hit.skor !== undefined && hit.skor !== "" ? Number(hit.skor) : null;
      };
      return fetch("/api/siswa")
        .then((r) => r.json())
        .then((d) => {
          const all = (d && d.data) || [];
          const inKelasAll = all.filter((s) => String(s.kelas) === String(kelas));
          populateAngkatan(inKelasAll);
          // Saat edit: pilih otomatis angkatan milik siswa yang tersimpan
          if (angkatanSelect && !angkatanSelect.value && keepMissing && saved.length) {
            const first = inKelasAll.find((s) => saved.some((x) =>
              (x.siswa_id && Number(x.siswa_id) === Number(s.id)) ||
              (x.nama && String(x.nama) === String(s.nama))));
            if (first && first.tahun) angkatanSelect.value = String(first.tahun);
          }
          const angkatan = angkatanSelect ? angkatanSelect.value : "";
          const inKelas = angkatan
            ? inKelasAll.filter((s) => String(s.tahun) === String(angkatan))
            : inKelasAll;
          detailRows = inKelas.map((s) => ({ siswa_id: s.id, nama: s.nama, skor: scoreOf(s) }));
          // Pertahankan nilai lama untuk siswa yang sudah tidak ada di kelas
          if (keepMissing) {
            const known = new Set(detailRows.map((d) => String(d.nama)));
            saved.forEach((d) => {
              if (!known.has(String(d.nama))) {
                detailRows.push({ siswa_id: d.siswa_id || null, nama: d.nama || "(siswa lama)", skor: d.skor ?? null });
              }
            });
          }
          renderSiswaList();
        })
        .catch(() => {
          siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Gagal memuat daftar siswa.</p>';
        });
    }

    function renderSiswaList() {
      if (!siswaListEl) return;
      if (!detailRows.length) {
        siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Tidak ada siswa pada kelas ini.</p>';
        recomputeSummary();
        return;
      }
      siswaListEl.innerHTML = detailRows
        .map((d, i) => `<div class="nilai-siswa-row">
          <span class="nilai-siswa-nama">${escapeHtml(d.nama)}</span>
          <input type="number" class="nilai-input" data-idx="${i}" min="0" max="100" step="1"
            value="${d.skor === null || d.skor === undefined ? "" : d.skor}" placeholder="—" />
        </div>`)
        .join("");
      siswaListEl.querySelectorAll(".nilai-input").forEach((inp) => {
        inp.addEventListener("input", () => {
          const idx = Number(inp.dataset.idx);
          const v = inp.value.trim();
          if (v === "") {
            detailRows[idx].skor = null;
          } else {
            let n = Number(v);
            if (Number.isFinite(n)) {
              if (n < 0) { n = 0; inp.value = 0; }
              if (n > 100) { n = 100; inp.value = 100; }
              detailRows[idx].skor = n;
            }
          }
          recomputeSummary();
        });
      });
      recomputeSummary();
    }

    function recomputeSummary() {
      const skor = detailRows.map((d) => d.skor).filter((s) => s !== null && s !== undefined);
      if (terisiEl) terisiEl.textContent = String(skor.length);
      if (rataEl) rataEl.textContent = skor.length ? (skor.reduce((a, b) => a + b, 0) / skor.length).toFixed(2) : "0.00";
    }

    function loadRows() {
      return fetch("/api/nilai")
        .then((r) => r.json())
        .then((d) => { rows = (d && d.data) || []; populateYears(); renderRows(); })
        .catch(() => {
          tbody.innerHTML = '<tr><td colspan="9" class="empty-row">Gagal memuat data.</td></tr>';
        });
    }

    function openModal() {
      formWrap.classList.add("show");
      formWrap.setAttribute("aria-hidden", "false");
      // gulir ke form agar terlihat saat dibuka
      if (formWrap.scrollIntoView) formWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function resetForm() {
      form.reset();
      clearFormError();
      editingId = null;
      detailRows = [];
      if (siswaListEl) siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Pilih kelas untuk menampilkan daftar siswa.</p>';
      recomputeSummary();
      submitBtn.textContent = "Simpan";
      if (modalTitle) modalTitle.textContent = "Input Nilai Siswa";
    }
    function closeModal() {
      formWrap.classList.remove("show");
      formWrap.setAttribute("aria-hidden", "true");
      resetForm();
    }
    function openEdit(id) {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      form.reset();
      clearFormError();
      form.tanggal.value = row.tanggal || "";
      form.jenis.value = row.jenis || "Tugas";
      let savedDetail = [];
      try { savedDetail = row.detail ? JSON.parse(row.detail) : []; } catch { savedDetail = []; }
      loadKelas().then(() => {
        kelasSelect.value = row.kelas || "";
        return loadMapelMaster();
      }).then(() => {
        isiMapelDatalist(row.mapel || "");
        isiMateriDatalist(row.mapel || "", row.materi || "");
        if (angkatanSelect) angkatanSelect.value = "";
        return loadSiswaKelas(row.kelas || "", savedDetail);
      });
      submitBtn.textContent = "Simpan Perubahan";
      if (modalTitle) modalTitle.textContent = "Edit Nilai";
      openModal();
    }

    // ---------- Viewer detail nilai ----------
    function openViewer(id) {
      const row = rows.find((r) => r.id === id);
      if (!row || !viewer) return;
      document.getElementById("nvi_tanggal").textContent = formatTanggal(row.tanggal);
      document.getElementById("nvi_kelas").textContent = row.kelas || "-";
      document.getElementById("nvi_mapel").textContent = row.mapel || "-";
      document.getElementById("nvi_materi").textContent = row.materi || "-";
      document.getElementById("nvi_jenis").textContent = row.jenis || "-";
      document.getElementById("nvi_terisi").textContent = String(row.terisi ?? 0);
      document.getElementById("nvi_rata").textContent = Number(row.rata_rata || 0).toFixed(2);

      let detail = [];
      try { detail = row.detail ? JSON.parse(row.detail) : []; } catch { detail = []; }
      const body = document.getElementById("nvi_body");
      if (!detail.length) {
        body.innerHTML = '<tr><td colspan="3" class="empty-row">Tidak ada detail nilai siswa.</td></tr>';
      } else {
        body.innerHTML = detail.map((d, i) => {
          const skor = d.skor === null || d.skor === undefined || d.skor === ""
            ? '<span style="color:var(--muted)">belum mengerjakan</span>'
            : d.skor;
          return `<tr><td>${i + 1}</td><td>${escapeHtml(d.nama || "-")}</td><td>${skor}</td></tr>`;
        }).join("");
      }
      viewer.classList.add("show");
      viewer.setAttribute("aria-hidden", "false");
    }
    function closeViewer() {
      if (!viewer) return;
      viewer.classList.remove("show");
      viewer.setAttribute("aria-hidden", "true");
    }

    // ---------- Export Excel: rekap nilai per siswa (format dokumen) ----------
    const exportModal = document.getElementById("nilaiExportModal");
    const exportMonthSel = document.getElementById("nilaiExportMonth");
    const exportYearSel = document.getElementById("nilaiExportYear");
    const exportKelasSel = document.getElementById("nilaiExportKelas");
    const exportMapelInput = document.getElementById("nilaiExportMapel");
    const exportMapelListEl = document.getElementById("nilaiExportMapelList");
    const exportError = document.getElementById("nilaiExportError");
    const exportSubmit = document.getElementById("nilaiExportSubmit");

    function closeExportModal() {
      if (!exportModal) return;
      exportModal.classList.remove("show");
      exportModal.setAttribute("aria-hidden", "true");
    }

    function setExportErr(field, msg) {
      const input = document.getElementById("nilaiExport" + field);
      const err = document.getElementById("err_nilaiExport" + field);
      if (input) input.closest(".field").classList.toggle("invalid", !!msg);
      if (err) err.textContent = msg || "";
    }

    async function openExportModal() {
      if (!exportModal) return;
      const years = [...new Set(rows
        .map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1])
        .filter(Boolean))].sort();
      exportYearSel.innerHTML = '<option value="">— Pilih Tahun —</option>' +
        years.map((t) => `<option value="${t}">${t}</option>`).join("");
      exportMonthSel.value = monthSel ? monthSel.value : "";
      exportYearSel.value = yearSel && years.includes(yearSel.value)
        ? yearSel.value
        : (years.length === 1 ? years[0] : "");
      try {
        const res = await fetch("/api/kelas");
        const list = res.ok ? ((await res.json()).data || []) : [];
        exportKelasSel.innerHTML = '<option value="">— Pilih Kelas —</option>' +
          list.map((k) => `<option value="${escapeAttr(k)}">${escapeAttr(k)}</option>`).join("");
      } catch { /* abaikan */ }
      await loadMapelMaster();
      exportMapelListEl.innerHTML = (mapelMasterCache || [])
        .map((m) => `<option value="${escapeAttr(m.nama)}"></option>`)
        .join("");
      exportMapelInput.value = "";
      ["Month", "Year", "Kelas", "Mapel"].forEach((f) => setExportErr(f, ""));
      exportError.textContent = "";
      exportError.classList.remove("show");
      exportModal.classList.add("show");
      exportModal.setAttribute("aria-hidden", "false");
    }

    // Tulis workbook berformat dokumen: kop, tabel nilai per tanggal, tanda tangan
    async function tulisExcelNilai({ dataRows, columns, month, year, mapel, kelasLabel, profil }) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Nilai", {
        pageSetup: {
          paperSize: 9, // A4
          orientation: "landscape",
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
        },
      });
      const NCOL = 5 + columns.length; // No, NIS, Nama, kolom per materi/tanggal..., Rata-Rata, Status
      const widths = [6, 12, 30, ...columns.map(() => 10), 9, 13];
      widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

      const borderAll = () => ({
        top: { style: "thin" }, left: { style: "thin" },
        bottom: { style: "thin" }, right: { style: "thin" },
      });
      const mergeText = (rowNum, value, font, height) => {
        ws.mergeCells(rowNum, 1, rowNum, NCOL);
        const c = ws.getCell(rowNum, 1);
        c.value = value;
        c.font = font;
        c.alignment = { horizontal: "center", vertical: "middle" };
        if (height) ws.getRow(rowNum).height = height;
      };

      // ---- Kop surat ----
      mergeText(1, "PEMERINTAH PROVINSI KALIMANTAN SELATAN", { bold: true, size: 12 }, 16);
      mergeText(2, "DINAS PENDIDIKAN DAN KEBUDAYAAN", { bold: true, size: 12 }, 16);
      mergeText(3, String(profil.sekolah).toUpperCase(), { bold: true, size: 14 }, 20);
      mergeText(4, String(profil.alamat || ""), { size: 9 }, 14);
      for (let i = 1; i <= NCOL; i++) ws.getCell(4, i).border = { bottom: { style: "double" } };
      ws.getRow(5).height = 8;

      // ---- Judul ----
      const periodeLabel = `${BULAN_ID[Number(month) - 1]} ${year}`;
      mergeText(7, "NILAI SISWA", { bold: true, size: 13, underline: true }, 20);
      mergeText(8, `Mata Pelajaran : ${mapel || "-"}`, { size: 10 }, 16);
      mergeText(9, `Bulan: ${periodeLabel} · Kelas: ${kelasLabel}`, { size: 10 }, 16);

      // ---- Header tabel (2 baris: materi di atas, tanggal di bawah) ----
      const HEADER_ROW = 11;
      const SUB_ROW = HEADER_ROW + 1;
      const labelTanggal = (t) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
        return m ? `${m[3]}/${m[2]}/${m[1]}` : t;
      };
      // Gaya seluruh sel header lebih dulu, lalu merge, lalu isi nilai.
      for (let c = 1; c <= NCOL; c++) {
        [HEADER_ROW, SUB_ROW].forEach((r) => {
          const cell = ws.getCell(r, c);
          cell.font = { bold: true, size: 9 };
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF0FF" } };
          cell.border = borderAll();
        });
      }
      const rataCol = 4 + columns.length; // kolom Rata-Rata
      const statusCol = rataCol + 1;      // kolom Status
      [[1, "No"], [2, "NIS"], [3, "Nama Siswa"], [rataCol, "Rata-Rata"], [statusCol, "Status"]]
        .forEach(([c, label]) => {
          ws.mergeCells(HEADER_ROW, c, SUB_ROW, c);
          ws.getCell(HEADER_ROW, c).value = label;
        });
      // Kelompokkan kolom per materi, satu blok merge per materi.
      let ci = 0;
      while (ci < columns.length) {
        const materiNama = columns[ci].materi;
        let cj = ci;
        while (cj < columns.length && columns[cj].materi === materiNama) cj++;
        const from = 4 + ci;
        const to = 4 + cj - 1;
        if (to > from) ws.mergeCells(HEADER_ROW, from, HEADER_ROW, to);
        ws.getCell(HEADER_ROW, from).value = `Materi : ${materiNama}`;
        for (let k = ci; k < cj; k++) {
          ws.getCell(SUB_ROW, 4 + k).value = labelTanggal(columns[k].tanggal);
        }
        ci = cj;
      }
      ws.getRow(HEADER_ROW).height = 26;
      ws.getRow(SUB_ROW).height = 18;

      // ---- Data ----
      const statusOf = (v) => v >= 90 ? "Sangat Baik" : v >= 80 ? "Baik" : v >= 70 ? "Cukup" : "Kurang";
      const statusFill = {
        "Sangat Baik": "FFE8F7EE", "Baik": "FFEEF0FF",
        "Cukup": "FFFFF4E0", "Kurang": "FFFDECEC",
      };
      const rataDari = (arr) => {
        if (!arr || !arr.length) return "";
        const v = arr.reduce((a, b) => a + b, 0) / arr.length;
        return Number(v.toFixed(2));
      };
      let rn = SUB_ROW + 1;
      dataRows.forEach((r, idx) => {
        const row = ws.getRow(rn++);
        const rata = rataDari(r.skor);
        const status = r.skor.length ? statusOf(rata) : "-";
        const nilai = [
          idx + 1, String(r.nis ?? ""), r.nama || "",
          ...columns.map((col) => rataDari(r.cols.get(col.key))),
          rata, status,
        ];
        nilai.forEach((v, i) => {
          const c = row.getCell(i + 1);
          c.value = v;
          c.border = borderAll();
          c.font = { size: 9 };
          c.alignment = { vertical: "middle", horizontal: i === 2 ? "left" : "center" };
          if (i === 1) c.numFmt = "@"; // NIS tetap teks (nol di depan tidak hilang)
          if (i >= 3 && i < nilai.length - 1) c.numFmt = "0.##";
          if (i === nilai.length - 1 && status !== "-") {
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusFill[status] } };
          }
        });
        row.height = 16;
      });
      if (!dataRows.length) {
        ws.mergeCells(rn, 1, rn, NCOL);
        const c = ws.getCell(rn, 1);
        c.value = "Tidak ada siswa pada filter ini.";
        c.alignment = { horizontal: "center" };
        c.font = { italic: true };
        rn++;
      }

      // ---- Tanda tangan ----
      const sig = rn + 2;
      const rightFrom = Math.max(NCOL - 3, 4);
      const block = (row, from, to, value, align, bold) => {
        ws.mergeCells(row, from, row, to);
        const c = ws.getCell(row, from);
        c.value = value;
        c.font = { size: 10, bold: !!bold };
        c.alignment = { horizontal: align };
      };
      const tglCetak = new Date().toLocaleDateString("id-ID", {
        day: "numeric", month: "long", year: "numeric",
      });
      block(sig, 1, 2, "Mengetahui,", "left");
      block(sig, rightFrom, NCOL, `Banjarmasin, ${tglCetak}`, "right");
      block(sig + 1, 1, 2, "Kepala Sekolah", "left");
      block(sig + 1, rightFrom, NCOL, "Guru Pengajar", "right");
      for (let i = 2; i <= 4; i++) ws.getRow(sig + i).height = 16;
      block(sig + 5, 1, 2, profil.nama_kepsek, "left", true);
      block(sig + 5, rightFrom, NCOL, profil.nama_guru, "right", true);
      block(sig + 6, 1, 2, `NIP. ${profil.nip_kepsek}`, "left");
      block(sig + 6, rightFrom, NCOL, `NIP. ${profil.nip}`, "right");

      // ---- Logo sekolah di kop ----
      try {
        const logoData = await fetchDataUrl("assets/logo-simp.png");
        const logoId = wb.addImage({ base64: logoData, extension: "png" });
        ws.addImage(logoId, { tl: { col: 0.1, row: 0.1 }, ext: { width: 58, height: 58 } });
      } catch { /* logo opsional */ }

      // ---- Unduh ----
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const mapelSlug = mapel ? "_" + mapel.replace(/[^\w]+/g, "_") : "";
      a.href = url;
      a.download = `nilai_${year}-${month}${mapelSlug}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    async function exportNilaiExcel() {
      if (typeof ExcelJS === "undefined") {
        alert("Library export (ExcelJS) belum termuat. Muat ulang halaman.");
        return;
      }
      const month = exportMonthSel.value;
      const year = exportYearSel.value;
      const kelas = exportKelasSel.value;
      const mapel = exportMapelInput.value.trim();
      exportError.textContent = "";
      exportError.classList.remove("show");
      ["Month", "Year", "Kelas", "Mapel"].forEach((f) => setExportErr(f, ""));
      let ok = true;
      if (!month) { setExportErr("Month", "Bulan wajib dipilih."); ok = false; }
      if (!year) { setExportErr("Year", "Tahun wajib dipilih."); ok = false; }
      if (!kelas) { setExportErr("Kelas", "Kelas wajib dipilih."); ok = false; }
      if (!mapel) { setExportErr("Mapel", "Mata pelajaran wajib diisi."); ok = false; }
      if (!ok) {
        exportError.textContent = "Lengkapi bulan, tahun, kelas, dan mata pelajaran terlebih dahulu.";
        exportError.classList.add("show");
        return;
      }
      if (mapel && !mapelAda(mapel)) {
        setExportErr("Mapel", "Mata pelajaran tidak ada di master data.");
        return;
      }

      exportSubmit.disabled = true;
      try {
        const profil = await ambilProfilPdf();
        if (!profil) return;

        const list = rows.filter((r) => {
          const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(r.tanggal || ""));
          if (!m || m[1] !== year || m[2] !== month) return false;
          if (kelas && String(r.kelas || "").trim() !== kelas) return false;
          if (mapel && String(r.mapel || "") !== mapel) return false;
          return true;
        });
        if (!list.length) {
          exportError.textContent = "Tidak ada data nilai pada filter ini.";
          exportError.classList.add("show");
          return;
        }

        const sRes = await fetch("/api/siswa");
        if (sRes.status === 401) { location.replace("/"); return; }
        const siswa = ((await sRes.json()).data) || [];

        // Kolom tabel: satu kolom per kombinasi materi + tanggal, dikelompokkan per materi.
        const colKey = (materi, tgl) => JSON.stringify([materi, tgl]);
        const colMap = new Map();
        list.forEach((r) => {
          const tgl = String(r.tanggal || "").slice(0, 10);
          const materiNama = String(r.materi || "").trim() || "(Tanpa Materi)";
          const key = colKey(materiNama, tgl);
          if (!colMap.has(key)) colMap.set(key, { materi: materiNama, tanggal: tgl, key });
        });
        const columns = [...colMap.values()].sort(
          (a, b) => a.materi.localeCompare(b.materi, "id", { sensitivity: "base" })
            || a.tanggal.localeCompare(b.tanggal)
        );

        // Agregasi skor per siswa per kolom (materi + tanggal)
        const per = new Map();
        list.forEach((r) => {
          let detail = [];
          try { detail = r.detail ? JSON.parse(r.detail) : []; } catch { detail = []; }
          const tgl = String(r.tanggal || "").slice(0, 10);
          const materiNama = String(r.materi || "").trim() || "(Tanpa Materi)";
          const key = colKey(materiNama, tgl);
          detail.forEach((d) => {
            const skor = Number(d.skor);
            if (!Number.isFinite(skor)) return;
            const sKey = d.siswa_id != null
              ? "id:" + d.siswa_id
              : "nm:" + String(d.nama || "").trim().toLowerCase();
            let a = per.get(sKey);
            if (!a) { a = { nama: d.nama || "", cols: new Map(), skor: [] }; per.set(sKey, a); }
            a.skor.push(skor);
            if (!a.cols.has(key)) a.cols.set(key, []);
            a.cols.get(key).push(skor);
          });
        });

        const kelasSet = new Set(list.map((r) => String(r.kelas || "").trim()).filter(Boolean));
        const kelasLabel = kelas || (kelasSet.size === 1 ? [...kelasSet][0] : "Semua Kelas");

        const used = new Set();
        const dataRows = [];
        siswa
          .filter((s) => !kelasSet.size || kelasSet.has(String(s.kelas || "").trim()))
          .sort((a, b) => String(a.kelas || "").localeCompare(String(b.kelas || ""), "id")
            || String(a.nama || "").localeCompare(String(b.nama || ""), "id", { sensitivity: "base" }))
          .forEach((s) => {
            const kId = "id:" + s.id;
            const kNm = "nm:" + String(s.nama || "").trim().toLowerCase();
            const a = per.get(kId) || per.get(kNm) || { cols: new Map(), skor: [] };
            if (per.has(kId)) used.add(kId);
            if (per.has(kNm)) used.add(kNm);
            dataRows.push({ nis: s.nis, nama: s.nama, cols: a.cols, skor: a.skor });
          });
        per.forEach((a, key) => {
          if (!used.has(key)) {
            dataRows.push({ nis: "-", nama: a.nama || "(tidak dikenal)", cols: a.cols, skor: a.skor });
          }
        });

        await tulisExcelNilai({ dataRows, columns, month, year, mapel, kelasLabel, profil });
        closeExportModal();
      } catch (err) {
        console.error(err);
        exportError.textContent = "Gagal membuat file Excel. Coba lagi.";
        exportError.classList.add("show");
      } finally {
        exportSubmit.disabled = false;
      }
    }

    async function submitHandler(e) {
      e.preventDefault();
      clearFormError();
      const tanggal = form.tanggal.value.trim();
      const kelas = form.kelas.value;
      const angkatan = form.angkatan.value;
      const mapel = form.mapel.value.trim();
      const materi = form.materi.value;
      const jenis = form.jenis.value;

      let ok = true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) { setErr("tanggal", "Tanggal wajib diisi."); ok = false; }
      if (!kelas) { setErr("kelas", "Kelas wajib dipilih."); ok = false; }
      if (!angkatan) { setErr("angkatan", "Tahun Angkatan wajib dipilih."); ok = false; }
      if (!mapel) { setErr("mapel", "Mata Pelajaran wajib dipilih."); ok = false; }
      if (!materi) { setErr("materi", "Materi wajib dipilih."); ok = false; }
      // Nilai harus berasal dari master data mapel.
      if (mapel && !mapelAda(mapel)) { setErr("mapel", "Mata pelajaran tidak ada di master data."); ok = false; }
      if (materi && !materiAda(mapel, materi)) { setErr("materi", "Materi tidak ada di master data mapel tersebut."); ok = false; }
      if (!ok) return;

      const detail = detailRows.map((d) => ({ siswa_id: d.siswa_id, nama: d.nama, skor: d.skor }));
      const payload = { tanggal, kelas, mapel, materi: form.materi.value, jenis, detail };
      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
      try {
        const url = editingId ? `/api/nilai/${editingId}` : "/api/nilai";
        const method = editingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) { closeModal(); loadRows(); return; }
        if (data.fieldErrors) {
          Object.keys(data.fieldErrors).forEach((k) => setErr(k, data.fieldErrors[k]));
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    }

    async function deleteRow(id) {
      if (!confirm("Hapus data nilai ini?")) return;
      try {
        const res = await fetch(`/api/nilai/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) loadRows();
        else alert(data.message || "Gagal menghapus data.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    // ---------- Listener ----------
    if (openBtn) openBtn.addEventListener("click", () => {
      resetForm();
      loadKelas();
      loadMapelMaster().then(() => {
        isiMapelDatalist("");
        isiMateriDatalist("", "");
      });
      openModal();
    });
    if (cancelBtn) cancelBtn.addEventListener("click", closeModal);
    if (kelasSelect) kelasSelect.addEventListener("change", () => loadSiswaKelas(kelasSelect.value, null));
    if (angkatanSelect) angkatanSelect.addEventListener("change", () => loadSiswaKelas(kelasSelect.value, detailRows, false));
    if (mapelInput) mapelInput.addEventListener("input", () => isiMateriDatalist(mapelInput.value, ""));

    // Validasi langsung: mapel/materi harus dari master data saat field ditinggalkan.
    function clearFieldErr(name) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const field = input.closest(".field");
      if (field) field.classList.remove("invalid");
      const err = field ? field.querySelector(".error") : null;
      if (err) err.textContent = "";
    }
    if (mapelInput) {
      mapelInput.addEventListener("input", () => clearFieldErr("mapel"));
      mapelInput.addEventListener("blur", () => {
        const val = mapelInput.value.trim();
        if (val && !mapelAda(val)) setErr("mapel", "Mata pelajaran tidak ada di master data.");
        else clearFieldErr("mapel");
      });
    }
    if (materiInput) {
      materiInput.addEventListener("input", () => clearFieldErr("materi"));
      materiInput.addEventListener("blur", () => {
        const val = materiInput.value.trim();
        if (val && !materiAda(mapelInput ? mapelInput.value.trim() : "", val)) {
          setErr("materi", "Materi tidak ada di master data mapel tersebut.");
        } else {
          clearFieldErr("materi");
        }
      });
    }
    if (viewerClose) viewerClose.addEventListener("click", closeViewer);
    if (viewer) viewer.addEventListener("click", (e) => { if (e.target === viewer) closeViewer(); });
    form.addEventListener("submit", submitHandler);
    if (monthSel) monthSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (yearSel) yearSel.addEventListener("change", () => { pager.reset(); renderRows(); });
    if (exportBtn) exportBtn.addEventListener("click", openExportModal);
    if (exportModal) {
      document.getElementById("nilaiExportClose").addEventListener("click", closeExportModal);
      document.getElementById("nilaiExportCancel").addEventListener("click", closeExportModal);
      exportModal.addEventListener("click", (e) => { if (e.target === exportModal) closeExportModal(); });
      exportMapelInput.addEventListener("input", () => setExportErr("Mapel", ""));
      exportMapelInput.addEventListener("blur", () => {
        const val = exportMapelInput.value.trim();
        if (val && !mapelAda(val)) setExportErr("Mapel", "Mata pelajaran tidak ada di master data.");
        else setExportErr("Mapel", "");
      });
      exportSubmit.addEventListener("click", exportNilaiExcel);
    }

    loadRows();
  }

  // ---------- Daftar Hadir ----------
  // Form input kehadiran per siswa (H/S/I/A). Saat disimpan, data dikirim ke
  // POST /api/jurnal sehingga otomatis muncul di halaman Jurnal dan bisa diedit di sana.
  function initDaftarHadir() {
    const formWrap = document.getElementById("daftarHadirFormWrap");
    const openBtn = document.getElementById("btnAddDaftarHadir");
    const cancelBtn = document.getElementById("daftarHadirCancel");
    const form = document.getElementById("daftarHadirForm");
    const formError = document.getElementById("daftarHadirFormError");
    const submitBtn = document.getElementById("daftarHadirSubmit");
    const kelasSelect = document.getElementById("dh_kelas");
    const angkatanSelect = document.getElementById("dh_angkatan");
    const mapelInput = document.getElementById("dh_mapel");
    const materiInput = document.getElementById("dh_materi");
    const mapelListEl = document.getElementById("dh_mapel_list");
    const materiListEl = document.getElementById("dh_materi_list");
    // Mapel & Materi berupa input pencarian (datalist), bukan dropdown.
    function isiMapelDatalist(selected) {
      if (!mapelListEl) return;
      const list = mapelMasterCache || [];
      mapelListEl.innerHTML = list
        .map((m) => `<option value="${escapeAttr(m.nama)}"></option>`)
        .join("");
      if (selected != null) mapelInput.value = selected;
    }
    function isiMateriDatalist(mapelNama, selected) {
      if (!materiListEl) return;
      const m = (mapelMasterCache || []).find((x) => x.nama === mapelNama);
      const list = (m && m.materi) || [];
      materiListEl.innerHTML = list
        .map((x) => `<option value="${escapeAttr(x.nama)}"></option>`)
        .join("");
      if (selected != null) materiInput.value = selected;
    }

    const siswaListEl = document.getElementById("daftarHadirSiswaList");
    const hadirEl = document.getElementById("dhHadir");
    const sakitEl = document.getElementById("dhSakit");
    const izinEl = document.getElementById("dhIzin");
    const alpaEl = document.getElementById("dhAlpa");
    const formTitle = document.getElementById("daftarHadirFormTitle");
    const tbody = document.getElementById("daftarHadirBody");
    const viewer = document.getElementById("daftarHadirViewer");
    const viewerClose = document.getElementById("daftarHadirViewerClose");
    const monthSel = document.getElementById("dhMonth");
    const yearSel = document.getElementById("dhYear");
    const kelasFilterSel = document.getElementById("dhKelas");
    const exportBtn = document.getElementById("btnExportDaftarHadir");
    const pager = createPager("daftarHadirPagination", renderRows);

    if (!form || !openBtn || !formWrap) return;

    const STATUS = [
      { code: "H", title: "Hadir" },
      { code: "S", title: "Sakit" },
      { code: "I", title: "Izin" },
      { code: "A", title: "Alpha" },
    ];
    let detailRows = []; // [{ siswa_id, nama, status }]
    let rows = [];       // entri jurnal yang berasal dari daftar hadir (punya detail)
    let editingId = null;

    const STATUS_LABEL = { H: "Hadir", S: "Sakit", I: "Izin", A: "Alpha" };
    const STATUS_CHIP = { H: "chip-done", S: "chip-monitor", I: "chip-bk", A: "chip-eskalasi" };
    const jamRange = (r) => [r.jam_mulai, r.jam_selesai].filter(Boolean).join(" - ") || "-";

    // Persentase kehadiran: Hadir / (Hadir + Sakit + Izin + Alpha) × 100
    function percentOf(r) {
      const hadir = Number(r.hadir || 0);
      const total = hadir + Number(r.sakit || 0) + Number(r.izin || 0) + Number(r.alpa || 0);
      return total ? (hadir / total) * 100 : 0;
    }

    function setErr(name, msg) {
      const el = document.getElementById("err_dh_" + name);
      if (el) el.textContent = msg;
      const field = el ? el.closest(".field") : null;
      if (field) field.classList.toggle("invalid", !!msg);
    }
    function clearErrors() {
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
      if (formError) { formError.textContent = ""; formError.classList.remove("show"); }
    }
    function showFormError(msg) {
      if (formError) { formError.textContent = msg; formError.classList.add("show"); }
    }

    function loadKelas() {
      return fetch("/api/kelas")
        .then((r) => r.json())
        .then((d) => {
          const list = (d && d.data) || [];
          const cur = kelasSelect.value;
          kelasSelect.innerHTML = '<option value="">— Pilih Kelas —</option>' +
            list.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
          if (list.includes(cur)) kelasSelect.value = cur;
        })
        .catch(() => {});
    }

    // Isi pilihan Tahun Angkatan dari data siswa pada kelas terpilih
    function populateAngkatan(list) {
      if (!angkatanSelect) return;
      const cur = angkatanSelect.value;
      const years = [...new Set(
        list.map((s) => String(s.tahun || "").trim()).filter(Boolean)
      )].sort((a, b) => b.localeCompare(a, "id", { numeric: true }));
      angkatanSelect.innerHTML = '<option value="">Semua Angkatan</option>' +
        years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join("");
      if (years.includes(cur)) angkatanSelect.value = cur;
    }

    function loadSiswaKelas(kelas, savedDetail, keepMissing = true) {
      if (!siswaListEl) return Promise.resolve();
      if (!kelas) {
        detailRows = [];
        siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Pilih kelas untuk menampilkan daftar siswa.</p>';
        populateAngkatan([]);
        recomputeSummary();
        return Promise.resolve();
      }
      const saved = Array.isArray(savedDetail) ? savedDetail : [];
      const statusOf = (s) => {
        const hit = saved.find(
          (d) => (d.siswa_id && s.id && Number(d.siswa_id) === Number(s.id)) ||
                 (d.nama && String(d.nama) === String(s.nama))
        );
        return hit && ["H", "S", "I", "A"].includes(String(hit.status)) ? hit.status : "H";
      };
      return fetch("/api/siswa")
        .then((r) => r.json())
        .then((d) => {
          const all = (d && d.data) || [];
          const inKelasAll = all.filter((s) => String(s.kelas) === String(kelas));
          populateAngkatan(inKelasAll);
          // Saat edit: pilih otomatis angkatan milik siswa yang tersimpan
          if (angkatanSelect && !angkatanSelect.value && keepMissing && saved.length) {
            const first = inKelasAll.find((s) => saved.some((d) =>
              (d.siswa_id && Number(d.siswa_id) === Number(s.id)) ||
              (d.nama && String(d.nama) === String(s.nama))));
            if (first && first.tahun) angkatanSelect.value = String(first.tahun);
          }
          const angkatan = angkatanSelect ? angkatanSelect.value : "";
          const inKelas = angkatan
            ? inKelasAll.filter((s) => String(s.tahun) === String(angkatan))
            : inKelasAll;
          detailRows = inKelas.map((s) => ({ siswa_id: s.id, nama: s.nama, status: statusOf(s) }));
          // Pertahankan siswa lama yang sudah tidak ada di master data
          if (keepMissing) {
            const known = new Set(detailRows.map((x) => String(x.nama)));
            saved.forEach((x) => {
              if (x.nama && !known.has(String(x.nama))) {
                detailRows.push({
                  siswa_id: x.siswa_id || null,
                  nama: x.nama,
                  status: ["H", "S", "I", "A"].includes(String(x.status)) ? x.status : "H",
                });
              }
            });
          }
          renderSiswaList();
        })
        .catch(() => {
          siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Gagal memuat daftar siswa.</p>';
        });
    }

    function renderSiswaList() {
      if (!siswaListEl) return;
      if (!detailRows.length) {
        siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Tidak ada siswa pada kelas ini.</p>';
        recomputeSummary();
        return;
      }
      siswaListEl.innerHTML = detailRows
        .map((d, i) => `<div class="nilai-siswa-row">
          <span class="nilai-siswa-nama">${escapeHtml(d.nama)}</span>
          <span class="absen-group" data-idx="${i}">
            ${STATUS.map((s) => `<button type="button" class="absen-btn${d.status === s.code ? " active" : ""}" data-status="${s.code}" title="${s.title}" aria-label="${s.title}">${s.code}</button>`).join("")}
          </span>
        </div>`)
        .join("");
      siswaListEl.querySelectorAll(".absen-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const group = btn.closest(".absen-group");
          const idx = Number(group.dataset.idx);
          detailRows[idx].status = btn.dataset.status;
          group.querySelectorAll(".absen-btn").forEach((b) => b.classList.toggle("active", b === btn));
          recomputeSummary();
        });
      });
      recomputeSummary();
    }

    function recomputeSummary() {
      const count = (code) => detailRows.filter((d) => d.status === code).length;
      if (hadirEl) hadirEl.textContent = String(count("H"));
      if (sakitEl) sakitEl.textContent = String(count("S"));
      if (izinEl) izinEl.textContent = String(count("I"));
      if (alpaEl) alpaEl.textContent = String(count("A"));
    }

    function openForm() {
      formWrap.classList.add("show");
      formWrap.setAttribute("aria-hidden", "false");
      if (formWrap.scrollIntoView) formWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function closeForm() {
      formWrap.classList.remove("show");
      formWrap.setAttribute("aria-hidden", "true");
      form.reset();
      detailRows = [];
      editingId = null;
      if (siswaListEl) siswaListEl.innerHTML = '<p class="nilai-siswa-empty">Pilih kelas untuk menampilkan daftar siswa.</p>';
      if (formTitle) formTitle.textContent = "Input Daftar Hadir";
      submitBtn.textContent = "Simpan";
      recomputeSummary();
      clearErrors();
    }

    // ---------- Tabel data daftar hadir ----------
    function formatTanggal(s) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      return m ? `${m[3]}/${m[2]}/${m[1]}` : (s || "-");
    }
    function escapeHtml(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    // ---------- Filter bulan, tahun & kelas ----------
    function getFiltered() {
      const month = monthSel ? monthSel.value : "";
      const year = yearSel ? yearSel.value : "";
      const kelas = kelasFilterSel ? kelasFilterSel.value : "";
      if (!month && !year && !kelas) return rows;
      return rows.filter((r) => {
        const m = /^(\d{4})-(\d{2})/.exec(String(r.tanggal || ""));
        if ((month || year) && !m) return false;
        if (year && m[1] !== year) return false;
        if (month && m[2] !== month) return false;
        if (kelas && String(r.kelas || "") !== kelas) return false;
        return true;
      });
    }

    function populateYears() {
      if (!yearSel) return;
      const cur = yearSel.value;
      const years = [...new Set(
        rows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(cur)) yearSel.value = cur;
    }

    function populateKelasFilter() {
      if (!kelasFilterSel) return;
      const cur = kelasFilterSel.value;
      const kelasList = [...new Set(rows.map((r) => String(r.kelas || "")).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
      kelasFilterSel.innerHTML = '<option value="">Semua Kelas</option>' +
        kelasList.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
      if (kelasList.includes(cur)) kelasFilterSel.value = cur;
    }

    function loadRows() {
      if (!tbody) return;
      fetch("/api/jurnal")
        .then((r) => r.json())
        .then((d) => {
          // Hanya entri yang berasal dari daftar hadir (memiliki detail per siswa)
          rows = ((d && d.data) || []).filter((r) => r.detail);
          populateYears();
          populateKelasFilter();
          renderRows();
        })
        .catch(() => {
          tbody.innerHTML = '<tr><td colspan="8" class="empty-row">Gagal memuat data.</td></tr>';
        });
    }

    function renderRows() {
      if (!tbody) return;
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-row">Belum ada data daftar hadir.</td></tr>';
        pager.render(0);
        return;
      }
      const list = getFiltered();
      if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-row">Tidak ada data pada bulan/tahun/kelas terpilih.</td></tr>';
        pager.render(0);
        return;
      }
      const view = pager.view(list, !!((monthSel && monthSel.value) || (yearSel && yearSel.value) || (kelasFilterSel && kelasFilterSel.value)));
      tbody.innerHTML = view.rows.map((r, i) => {
        // Bedakan entri yang masuk Jurnal dan yang tidak
        const keJurnal = Number(r.input_jurnal) !== 0;
        return `<tr class="${keJurnal ? "row-jurnal" : "row-no-jurnal"}">
        <td>${view.offset + i + 1}</td>
        <td>${escapeHtml(formatTanggal(r.tanggal))}</td>
        <td>${escapeHtml(jamRange(r))}</td>
        <td>${escapeHtml(r.kelas)}</td>
        <td>${escapeHtml(r.mapel)}</td>
        <td>${escapeHtml(r.materi || "-")}</td>
        <td>${percentOf(r).toFixed(1)}%</td>
        <td><span class="chip ${keJurnal ? "chip-done" : "chip-muted"}">${keJurnal ? "✓ Masuk" : "– Tidak"}</span></td>
        <td class="cell-actions">
          <button class="btn-view" data-view="${r.id}" title="Lihat" aria-label="Lihat">👁️</button>
          <button class="btn-edit" data-edit="${r.id}" title="Edit" aria-label="Edit">✏️</button>
          <button class="btn-delete" data-del="${r.id}" title="Hapus" aria-label="Hapus">🗑️</button>
        </td>
      </tr>`;
      }).join("");
      tbody.querySelectorAll("[data-view]").forEach((b) =>
        b.addEventListener("click", () => openViewer(Number(b.dataset.view))));
      tbody.querySelectorAll("[data-edit]").forEach((b) =>
        b.addEventListener("click", () => openEdit(Number(b.dataset.edit))));
      tbody.querySelectorAll("[data-del]").forEach((b) =>
        b.addEventListener("click", () => deleteRow(Number(b.dataset.del))));
    }

    function openViewer(id) {
      const row = rows.find((r) => r.id === id);
      if (!row || !viewer) return;
      document.getElementById("dhv_tanggal").textContent = formatTanggal(row.tanggal);
      document.getElementById("dhv_jam").textContent = jamRange(row);
      document.getElementById("dhv_kelas").textContent = row.kelas || "-";
      document.getElementById("dhv_mapel").textContent = row.mapel || "-";
      document.getElementById("dhv_materi").textContent = row.materi || "-";
      document.getElementById("dhv_tugas").textContent = row.tugas || "-";
      document.getElementById("dhv_evaluasi").textContent = row.evaluasi || "-";
      document.getElementById("dhv_keterangan").textContent = row.keterangan || "-";
      let detail = [];
      try { detail = row.detail ? JSON.parse(row.detail) : []; } catch { detail = []; }
      const body = document.getElementById("dhv_body");
      body.innerHTML = detail.length
        ? detail.map((d, i) => `<tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(d.nama || "-")}</td>
            <td><span class="chip ${STATUS_CHIP[d.status] || ""}">${STATUS_LABEL[d.status] || d.status || "-"}</span></td>
          </tr>`).join("")
        : '<tr><td colspan="3" class="empty-row">Tidak ada detail siswa.</td></tr>';
      viewer.classList.add("show");
      viewer.setAttribute("aria-hidden", "false");
    }
    function closeViewer() {
      if (!viewer) return;
      viewer.classList.remove("show");
      viewer.setAttribute("aria-hidden", "true");
    }

    function openEdit(id) {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      editingId = id;
      form.reset();
      form.input_jurnal.checked = Number(row.input_jurnal) !== 0;
      clearErrors();
      form.tanggal.value = row.tanggal || "";
      form.jam_mulai.value = row.jam_mulai || "";
      form.jam_selesai.value = row.jam_selesai || "";
      form.mapel.value = row.mapel || "";
      form.materi.value = row.materi || "";
      form.tugas.value = row.tugas || "";
      form.evaluasi.value = row.evaluasi || "";
      form.keterangan.value = row.keterangan || "";
      let savedDetail = [];
      try { savedDetail = row.detail ? JSON.parse(row.detail) : []; } catch { savedDetail = []; }
      loadKelas().then(() => {
        kelasSelect.value = row.kelas || "";
        return loadMapelMaster();
      }).then(() => {
        isiMapelDatalist(row.mapel || "");
        isiMateriDatalist(row.mapel || "", row.materi || "");
        if (angkatanSelect) angkatanSelect.value = "";
        return loadSiswaKelas(row.kelas || "", savedDetail);
      });
      if (formTitle) formTitle.textContent = "Edit Daftar Hadir";
      submitBtn.textContent = "Simpan Perubahan";
      openForm();
    }

    async function deleteRow(id) {
      if (!confirm("Hapus data daftar hadir ini? Data di halaman Jurnal juga akan terhapus.")) return;
      try {
        const res = await fetch(`/api/jurnal/${id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          closeViewer();
          loadRows();
          document.dispatchEvent(new Event("jurnal:reload"));
        } else {
          alert(data.message || "Gagal menghapus data.");
        }
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    openBtn.addEventListener("click", () => {
      closeForm();
      loadKelas();
      loadMapelMaster().then(() => {
        isiMapelDatalist("");
        isiMateriDatalist("", "");
      });
      openForm();
    });
    if (cancelBtn) cancelBtn.addEventListener("click", closeForm);
    if (kelasSelect) kelasSelect.addEventListener("change", () => loadSiswaKelas(kelasSelect.value));
    if (angkatanSelect) angkatanSelect.addEventListener("change", () => loadSiswaKelas(kelasSelect.value, detailRows, false));
    if (mapelInput) mapelInput.addEventListener("input", () => isiMateriDatalist(mapelInput.value, ""));

    // Validasi langsung: mapel/materi harus dari master data saat field ditinggalkan.
    function clearFieldErr(name) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const field = input.closest(".field");
      if (field) field.classList.remove("invalid");
      const err = field ? field.querySelector(".error") : null;
      if (err) err.textContent = "";
    }
    if (mapelInput) {
      mapelInput.addEventListener("input", () => clearFieldErr("mapel"));
      mapelInput.addEventListener("blur", () => {
        const val = mapelInput.value.trim();
        if (val && !mapelAda(val)) setErr("mapel", "Mata pelajaran tidak ada di master data.");
        else clearFieldErr("mapel");
      });
    }
    if (materiInput) {
      materiInput.addEventListener("input", () => clearFieldErr("materi"));
      materiInput.addEventListener("blur", () => {
        const val = materiInput.value.trim();
        if (val && !materiAda(mapelInput ? mapelInput.value.trim() : "", val)) {
          setErr("materi", "Materi tidak ada di master data mapel tersebut.");
        } else {
          clearFieldErr("materi");
        }
      });
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      clearErrors();
      const v = (n) => form.querySelector(`[name="${n}"]`).value.trim();
      let ok = true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v("tanggal"))) { setErr("tanggal", "Tanggal wajib diisi."); ok = false; }
      const jamMulai = v("jam_mulai");
      const jamSelesai = v("jam_selesai");
      if (jamMulai && !/^\d{2}:\d{2}$/.test(jamMulai)) { setErr("jam_mulai", "Format jam tidak valid."); ok = false; }
      if (jamSelesai && !/^\d{2}:\d{2}$/.test(jamSelesai)) { setErr("jam_selesai", "Format jam tidak valid."); ok = false; }
      if (/^\d{2}:\d{2}$/.test(jamMulai) && /^\d{2}:\d{2}$/.test(jamSelesai) && jamSelesai <= jamMulai) { setErr("jam_selesai", "Jam selesai harus lebih besar dari jam mulai."); ok = false; }
      // Jam, mapel, dan materi wajib hanya bila entri dimasukkan ke Jurnal.
      if (form.input_jurnal.checked) {
        if (!jamMulai) { setErr("jam_mulai", "Wajib diisi karena input ke Jurnal."); ok = false; }
        if (!jamSelesai) { setErr("jam_selesai", "Wajib diisi karena input ke Jurnal."); ok = false; }
        if (!v("mapel")) { setErr("mapel", "Wajib diisi karena input ke Jurnal."); ok = false; }
        if (!v("materi")) { setErr("materi", "Wajib diisi karena input ke Jurnal."); ok = false; }
      }
      // Mapel/materi yang diisi harus berasal dari master data.
      if (v("mapel") && !mapelAda(v("mapel"))) { setErr("mapel", "Mata pelajaran tidak ada di master data."); ok = false; }
      if (v("materi") && !materiAda(v("mapel"), v("materi"))) { setErr("materi", "Materi tidak ada di master data mapel tersebut."); ok = false; }
      if (!v("kelas")) { setErr("kelas", "Pilih kelas."); ok = false; }
      if (!v("angkatan")) { setErr("angkatan", "Tahun Angkatan wajib dipilih."); ok = false; }
      if (!detailRows.length) { setErr("detail", "Pilih kelas agar daftar siswa tampil."); ok = false; }
      if (!ok) return;

      const count = (code) => detailRows.filter((d) => d.status === code).length;
      const payload = {
        tanggal: v("tanggal"),
        jam_mulai: v("jam_mulai"),
        jam_selesai: v("jam_selesai"),
        kelas: v("kelas"),
        mapel: v("mapel"),
        materi: v("materi"),
        hadir: count("H"),
        sakit: count("S"),
        izin: count("I"),
        alpa: count("A"),
        tugas: v("tugas"),
        evaluasi: v("evaluasi"),
        keterangan: v("keterangan"),
        detail: detailRows.map((d) => ({ siswa_id: d.siswa_id, nama: d.nama, status: d.status })),
        input_jurnal: form.input_jurnal.checked ? 1 : 0,
      };

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
      try {
        const res = await fetch(editingId ? `/api/jurnal/${editingId}` : "/api/jurnal", {
          method: editingId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          closeForm();
          loadRows();
          // Segarkan tabel Jurnal agar perubahan langsung tampil.
          document.dispatchEvent(new Event("jurnal:reload"));
          return;
        }
        if (data.fieldErrors) Object.keys(data.fieldErrors).forEach((k) => setErr(k, data.fieldErrors[k]));
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Simpan";
      }
    });

    // Tanda wajib mengikuti checkbox "Input ke Jurnal"
    function syncConditionalRequired() {
      const on = form.input_jurnal.checked;
      ["jam_mulai", "jam_selesai", "mapel", "materi"].forEach((n) => {
        const input = form.querySelector(`[name="${n}"]`);
        const mark = input && input.closest(".field").querySelector(".req-cond");
        if (mark) mark.hidden = !on;
      });
    }
    form.input_jurnal.addEventListener("change", syncConditionalRequired);
    syncConditionalRequired();

    // ---------- Export Excel: rekap kehadiran per siswa (format dokumen) ----------
    const exportModal = document.getElementById("dhExportModal");
    const exportMonthSel = document.getElementById("dhExportMonth");
    const exportYearSel = document.getElementById("dhExportYear");
    const exportKelasSel = document.getElementById("dhExportKelas");
    const exportError = document.getElementById("dhExportError");
    const exportSubmit = document.getElementById("dhExportSubmit");

    function setExportErr(field, msg) {
      const input = document.getElementById("dhExport" + field);
      const err = document.getElementById("err_dhExport" + field);
      if (input && input.closest(".field")) input.closest(".field").classList.toggle("invalid", !!msg);
      if (err) err.textContent = msg || "";
    }

    function closeExportModal() {
      if (!exportModal) return;
      exportModal.classList.remove("show");
      exportModal.setAttribute("aria-hidden", "true");
    }

    async function openExportModal() {
      if (!exportModal) return;
      const years = [...new Set(rows
        .map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1])
        .filter(Boolean))].sort();
      exportYearSel.innerHTML = '<option value="">— Pilih Tahun —</option>' +
        years.map((t) => `<option value="${t}">${t}</option>`).join("");
      exportMonthSel.value = monthSel ? monthSel.value : "";
      exportYearSel.value = yearSel && years.includes(yearSel.value)
        ? yearSel.value
        : (years.length === 1 ? years[0] : "");
      try {
        const res = await fetch("/api/kelas");
        const list = res.ok ? ((await res.json()).data || []) : [];
        exportKelasSel.innerHTML = '<option value="">— Pilih Kelas —</option>' +
          list.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
      } catch { /* abaikan */ }
      ["Month", "Year", "Kelas"].forEach((f) => setExportErr(f, ""));
      exportError.textContent = "";
      exportError.classList.remove("show");
      exportModal.classList.add("show");
      exportModal.setAttribute("aria-hidden", "false");
    }

    // Tulis workbook berformat dokumen (kop, tabel rekap, tanda tangan)
    async function tulisExcelDaftarHadir({ dataRows, tanggalList, month, year, kelas, profil }) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Daftar Hadir", {
        pageSetup: {
          paperSize: 9, // A4
          orientation: "landscape",
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
        },
      });
      // No, NIS, Nama, satu kolom per tanggal, lalu H I S A % Status
      const NCOL = 9 + tanggalList.length;
      const widths = [6, 12, 30, ...tanggalList.map(() => 10), 5, 5, 5, 5, 7, 13];
      widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

      const borderAll = () => ({
        top: { style: "thin" }, left: { style: "thin" },
        bottom: { style: "thin" }, right: { style: "thin" },
      });
      const mergeText = (rowNum, value, font, height) => {
        ws.mergeCells(rowNum, 1, rowNum, NCOL);
        const c = ws.getCell(rowNum, 1);
        c.value = value;
        c.font = font;
        c.alignment = { horizontal: "center", vertical: "middle" };
        if (height) ws.getRow(rowNum).height = height;
      };

      // ---- Kop surat ----
      mergeText(1, "PEMERINTAH PROVINSI KALIMANTAN SELATAN", { bold: true, size: 12 }, 16);
      mergeText(2, "DINAS PENDIDIKAN DAN KEBUDAYAAN", { bold: true, size: 12 }, 16);
      mergeText(3, String(profil.sekolah).toUpperCase(), { bold: true, size: 14 }, 20);
      mergeText(4, String(profil.alamat || ""), { size: 9 }, 14);
      for (let i = 1; i <= NCOL; i++) ws.getCell(4, i).border = { bottom: { style: "double" } };
      ws.getRow(5).height = 8;

      // ---- Judul ----
      const periodeLabel = `${BULAN_ID[Number(month) - 1]} ${year}`;
      mergeText(7, "DAFTAR HADIR SISWA", { bold: true, size: 13, underline: true }, 20);
      mergeText(8, `Bulan: ${periodeLabel}${kelas ? " · Kelas: " + kelas : ""}`, { size: 10 }, 16);

      // ---- Header tabel ----
      const HEADER_ROW = 10;
      const labelTanggal = (t) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
        return m ? `${m[3]}/${m[2]}/${m[1]}` : t;
      };
      const headers = [
        "No", "NIS", "Nama Siswa",
        ...tanggalList.map(labelTanggal),
        "H", "I", "S", "A", "%", "Status",
      ];
      headers.forEach((label, i) => {
        const c = ws.getCell(HEADER_ROW, i + 1);
        c.value = label;
        c.font = { bold: true, size: 9 };
        c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF0FF" } };
        c.border = borderAll();
      });
      ws.getRow(HEADER_ROW).height = 26;

      // ---- Data ----
      const statusOf = (pct) => pct >= 90 ? "Sangat Baik" : pct >= 80 ? "Baik" : pct >= 70 ? "Cukup" : "Kurang";
      const statusFill = {
        "Sangat Baik": "FFE8F7EE", "Baik": "FFEEF0FF",
        "Cukup": "FFFFF4E0", "Kurang": "FFFDECEC",
      };
      let rn = HEADER_ROW + 1;
      dataRows.forEach((r, idx) => {
        const row = ws.getRow(rn++);
        const total = r.H + r.I + r.S + r.A;
        const pct = total ? (r.H / total) * 100 : 0;
        const status = statusOf(pct);
        const nilai = [
          idx + 1, String(r.nis ?? ""), r.nama || "",
          ...tanggalList.map((t) => (r.days && r.days.get(t) ? r.days.get(t).join("/") : "")),
          r.H, r.I, r.S, r.A, Number(pct.toFixed(1)), status,
        ];
        nilai.forEach((v, i) => {
          const c = row.getCell(i + 1);
          c.value = v;
          c.border = borderAll();
          c.font = { size: 9 };
          c.alignment = { vertical: "middle", horizontal: i === 2 ? "left" : "center" };
          if (i === 1) c.numFmt = "@"; // NIS tetap teks (nol di depan tidak hilang)
          if (i === nilai.length - 2) c.numFmt = "0.0";
          if (i === nilai.length - 1) {
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusFill[status] } };
          }
        });
        row.height = 16;
      });
      if (!dataRows.length) {
        ws.mergeCells(rn, 1, rn, NCOL);
        const c = ws.getCell(rn, 1);
        c.value = "Tidak ada siswa pada filter ini.";
        c.alignment = { horizontal: "center" };
        c.font = { italic: true };
        rn++;
      }

      // ---- Tanda tangan ----
      const sig = rn + 2;
      const rightFrom = Math.max(NCOL - 3, 5);
      const block = (row, from, to, value, align, bold) => {
        ws.mergeCells(row, from, row, to);
        const c = ws.getCell(row, from);
        c.value = value;
        c.font = { size: 10, bold: !!bold };
        c.alignment = { horizontal: align };
      };
      const tglCetak = new Date().toLocaleDateString("id-ID", {
        day: "numeric", month: "long", year: "numeric",
      });
      block(sig, 1, 3, "Mengetahui,", "left");
      block(sig, rightFrom, NCOL, `Banjarmasin, ${tglCetak}`, "right");
      block(sig + 1, 1, 3, "Kepala Sekolah", "left");
      block(sig + 1, rightFrom, NCOL, "Guru Pengajar", "right");
      for (let i = 2; i <= 4; i++) ws.getRow(sig + i).height = 16;
      block(sig + 5, 1, 3, profil.nama_kepsek, "left", true);
      block(sig + 5, rightFrom, NCOL, profil.nama_guru, "right", true);
      block(sig + 6, 1, 3, `NIP. ${profil.nip_kepsek}`, "left");
      block(sig + 6, rightFrom, NCOL, `NIP. ${profil.nip}`, "right");

      // ---- Logo sekolah di kop ----
      try {
        const logoData = await fetchDataUrl("assets/logo-simp.png");
        const logoId = wb.addImage({ base64: logoData, extension: "png" });
        ws.addImage(logoId, { tl: { col: 0.1, row: 0.1 }, ext: { width: 58, height: 58 } });
      } catch { /* logo opsional */ }

      // ---- Unduh ----
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `daftar_hadir_${year}-${month}${kelas ? "_" + kelas.replace(/[^\w]+/g, "_") : ""}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    async function exportRekapExcel() {
      if (typeof ExcelJS === "undefined") {
        alert("Library export (ExcelJS) belum termuat. Muat ulang halaman.");
        return;
      }
      const month = exportMonthSel.value;
      const year = exportYearSel.value;
      const kelas = exportKelasSel.value;
      exportError.textContent = "";
      exportError.classList.remove("show");
      ["Month", "Year", "Kelas"].forEach((f) => setExportErr(f, ""));
      let ok = true;
      if (!month) { setExportErr("Month", "Bulan wajib dipilih."); ok = false; }
      if (!year) { setExportErr("Year", "Tahun wajib dipilih."); ok = false; }
      if (!kelas) { setExportErr("Kelas", "Kelas wajib dipilih."); ok = false; }
      if (!ok) {
        exportError.textContent = "Lengkapi bulan, tahun, dan kelas terlebih dahulu.";
        exportError.classList.add("show");
        return;
      }

      exportSubmit.disabled = true;
      try {
        const profil = await ambilProfilPdf();
        if (!profil) return;

        const [sRes, jRes] = await Promise.all([fetch("/api/siswa"), fetch("/api/jurnal")]);
        if (sRes.status === 401 || jRes.status === 401) { location.replace("/"); return; }
        const siswa = ((await sRes.json()).data) || [];
        const jurnal = ((await jRes.json()).data) || [];

        // Agregasi status kehadiran per siswa per tanggal pada periode terpilih
        const per = new Map();
        jurnal.forEach((j) => {
          const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(j.tanggal || ""));
          if (!m || m[1] !== year || m[2] !== month) return;
          if (kelas && String(j.kelas || "").trim() !== kelas) return;
          const tgl = `${m[1]}-${m[2]}-${m[3]}`;
          let detail = [];
          try { detail = j.detail ? JSON.parse(j.detail) : []; } catch { detail = []; }
          detail.forEach((d) => {
            const key = d.siswa_id != null
              ? "id:" + d.siswa_id
              : "nm:" + String(d.nama || "").trim().toLowerCase();
            let a = per.get(key);
            if (!a) { a = { nama: d.nama || "", days: new Map(), H: 0, I: 0, S: 0, A: 0 }; per.set(key, a); }
            const st = ["H", "S", "I", "A"].includes(d.status) ? d.status : "H";
            a[st]++;
            if (!a.days.has(tgl)) a.days.set(tgl, []);
            const arr = a.days.get(tgl);
            if (!arr.includes(st)) arr.push(st);
          });
        });

        // Daftar tanggal (kolom tabel) dari data pada periode terpilih
        const tanggalSet = new Set();
        per.forEach((a) => a.days.forEach((_, t) => tanggalSet.add(t)));
        const tanggalList = [...tanggalSet].sort();

        const used = new Set();
        const dataRows = [];
        siswa
          .filter((s) => !kelas || String(s.kelas || "").trim() === kelas)
          .sort((a, b) => String(a.kelas || "").localeCompare(String(b.kelas || ""), "id")
            || String(a.nama || "").localeCompare(String(b.nama || ""), "id", { sensitivity: "base" }))
          .forEach((s) => {
            const kId = "id:" + s.id;
            const kNm = "nm:" + String(s.nama || "").trim().toLowerCase();
            const a = per.get(kId) || per.get(kNm) || { days: new Map(), H: 0, I: 0, S: 0, A: 0 };
            if (per.has(kId)) used.add(kId);
            if (per.has(kNm)) used.add(kNm);
            dataRows.push({ nis: s.nis, nama: s.nama, days: a.days, H: a.H, I: a.I, S: a.S, A: a.A });
          });
        // Entri kehadiran milik siswa yang sudah tidak ada di master data
        per.forEach((a, key) => {
          if (!used.has(key)) {
            dataRows.push({ nis: "-", nama: a.nama || "(tidak dikenal)", days: a.days, H: a.H, I: a.I, S: a.S, A: a.A });
          }
        });

        await tulisExcelDaftarHadir({ dataRows, tanggalList, month, year, kelas, profil });
        closeExportModal();
      } catch (err) {
        console.error(err);
        exportError.textContent = "Gagal membuat file Excel. Coba lagi.";
        exportError.classList.add("show");
      } finally {
        exportSubmit.disabled = false;
      }
    }


    // Filter bulan/tahun/kelas langsung diterapkan saat pilihan berubah.
    function applyFilter() {
      pager.reset();
      renderRows();
    }
    [monthSel, yearSel, kelasFilterSel].forEach((sel) => {
      if (sel) sel.addEventListener("change", applyFilter);
    });
    if (exportBtn) exportBtn.addEventListener("click", openExportModal);
    if (exportModal) {
      document.getElementById("dhExportClose").addEventListener("click", closeExportModal);
      document.getElementById("dhExportCancel").addEventListener("click", closeExportModal);
      exportModal.addEventListener("click", (e) => { if (e.target === exportModal) closeExportModal(); });
      exportSubmit.addEventListener("click", exportRekapExcel);
    }

    if (viewerClose) viewerClose.addEventListener("click", closeViewer);
    if (viewer) viewer.addEventListener("click", (e) => { if (e.target === viewer) closeViewer(); });

    // Muat ulang tabel saat data diubah dari halaman Jurnal
    document.addEventListener("daftarhadir:reload", loadRows);

    loadRows();
  }

  function initJurnal() {
    const modal = document.getElementById("jurnalModal");
    const closeBtn = document.getElementById("jurnalModalClose");
    const cancelBtn = document.getElementById("jurnalCancel");
    const form = document.getElementById("jurnalForm");
    const formError = document.getElementById("jurnalFormError");
    const submitBtn = document.getElementById("jurnalSubmit");
    const tbody = document.getElementById("jurnalBody");
    const pagination = document.getElementById("jurnalPagination");

    if (!modal || !form) return;

    let editingId = null; // null = tambah baru; angka = sedang mengedit
    let jurnalRows = [];  // cache data baris untuk tombol Edit

    const PAGE_SIZE = 50;
    let currentPage = 1;

    // ---------- Filter bulan & tahun ----------
    const monthSel = document.getElementById("jurnalMonth");
    const yearSel = document.getElementById("jurnalYear");

    function getFilteredRows() {
      const month = monthSel ? monthSel.value : "";
      const year = yearSel ? yearSel.value : "";
      if (!month && !year) return jurnalRows;
      return jurnalRows.filter((r) => {
        const m = /^(\d{4})-(\d{2})/.exec(String(r.tanggal || ""));
        if (!m) return false;
        const y = m[1], mo = m[2];
        if (year && y !== year) return false;
        if (month && mo !== month) return false;
        return true;
      });
    }

    // Isi dropdown tahun dari tahun yang ada pada data jurnal
    function populateYears() {
      if (!yearSel) return;
      const current = yearSel.value;
      const years = [...new Set(
        jurnalRows.map((r) => (/^(\d{4})/.exec(String(r.tanggal || "")) || [])[1]).filter(Boolean)
      )].sort();
      yearSel.innerHTML = '<option value="">Semua Tahun</option>' +
        years.map((y) => `<option value="${y}">${y}</option>`).join("");
      if (years.includes(current)) yearSel.value = current;
    }

    function applyFilter() {
      currentPage = 1;
      renderJurnalPage();
    }

    // Filter bulan/tahun langsung diterapkan saat pilihan berubah.
    if (monthSel) monthSel.addEventListener("change", applyFilter);
    if (yearSel) yearSel.addEventListener("change", applyFilter);

    // ---------- Export ke Excel (.xlsx via ExcelJS) ----------

    // Rentang jam untuk tampilan tabel/export, mis. "07:00 - 08:30"
    function formatJamRange(r) {
      if (!r.jam_mulai && !r.jam_selesai) return "-";
      if (!r.jam_selesai) return r.jam_mulai;
      if (!r.jam_mulai) return r.jam_selesai;
      return `${r.jam_mulai} - ${r.jam_selesai}`;
    }

    // Export PDF Jurnal (format dokumen resmi yang sama dengan Foto KBM)
    const pdfBtn = document.getElementById("btnExportJurnalPdf");
    async function exportJurnalPdf() {
      const rows = getFilteredRows();
      await exportPdfTabel({
        judul: "JURNAL HARIAN PEMBELAJARAN",
        filePrefix: "jurnal",
        periode: periodeDariFilter(
          document.getElementById("jurnalMonth"),
          document.getElementById("jurnalYear")
        ),
        kolom: [
          { label: "No", key: "no", weight: 3, align: "center" },
          { label: "Tanggal", key: "tanggal", weight: 8 },
          { label: "Jam", key: "jam", weight: 8 },
          { label: "Kelas", key: "kelas", weight: 6 },
          { label: "Mapel", key: "mapel", weight: 10 },
          { label: "Materi", key: "materi", weight: 16 },
          { label: "H", key: "hadir", weight: 3, align: "center" },
          { label: "S", key: "sakit", weight: 3, align: "center" },
          { label: "I", key: "izin", weight: 3, align: "center" },
          { label: "A", key: "alpa", weight: 3, align: "center" },
          { label: "Tugas", key: "tugas", weight: 12 },
          { label: "Evaluasi", key: "evaluasi", weight: 12 },
          { label: "Keterangan", key: "keterangan", weight: 16 },
        ],
        baris: rows.map((r, i) => ({
          no: i + 1,
          tanggal: formatTanggal(r.tanggal),
          jam: formatJamRange(r),
          kelas: r.kelas || "",
          mapel: r.mapel || "",
          materi: r.materi || "",
          hadir: Number(r.hadir) || 0,
          sakit: Number(r.sakit) || 0,
          izin: Number(r.izin) || 0,
          alpa: Number(r.alpa) || 0,
          tugas: r.tugas || "",
          evaluasi: r.evaluasi || "",
          keterangan: r.keterangan || "",
        })),
      });
    }
    if (pdfBtn) pdfBtn.addEventListener("click", exportJurnalPdf);

    // ---------- Dropdown Kelas dari master data siswa ----------
    const kelasSelect = document.getElementById("j_kelas");
    async function loadKelasOptions() {
      if (!kelasSelect) return;
      try {
        const res = await fetch("/api/kelas");
        if (res.status === 401) return;
        const data = await res.json();
        const list = (data && data.data) || [];
        const current = kelasSelect.value;
        kelasSelect.innerHTML =
          '<option value="">— Pilih Kelas —</option>' +
          list.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join("");
        if (list.includes(current)) kelasSelect.value = current;
      } catch {
        /* abaikan bila gagal */
      }
    }
    loadKelasOptions();

    function openModal(title) {
      modal.querySelector(".modal-header h3").textContent = title;
      modal.classList.add("show");
      modal.setAttribute("aria-hidden", "false");
      setTimeout(() => document.getElementById("j_tanggal").focus(), 50);
    }

    // Buka modal untuk EDIT (diisi data baris terpilih)
    function openEdit(row) {
      editingId = row.id;
      clearErrors();
      hideFormError();
      form.tanggal.value = row.tanggal;
      form.jam_mulai.value = row.jam_mulai;
      form.jam_selesai.value = row.jam_selesai;
      form.kelas.value = row.kelas;
      form.mapel.value = row.mapel;
      form.materi.value = row.materi;
      form.hadir.value = row.hadir;
      form.sakit.value = row.sakit;
      form.izin.value = row.izin;
      form.alpa.value = row.alpa;
      form.tugas.value = row.tugas || "";
      form.evaluasi.value = row.evaluasi || "";
      form.keterangan.value = row.keterangan || "";
      submitBtn.textContent = "Simpan Perubahan";
      openModal("Edit Jurnal");
    }

    // Tutup modal
    function closeModal() {
      modal.classList.remove("show");
      modal.setAttribute("aria-hidden", "true");
    }
    closeBtn.addEventListener("click", closeModal);
    cancelBtn.addEventListener("click", closeModal);
    modal.addEventListener("click", function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("show")) closeModal();
    });

    function clearErrors() {
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }

    function hideFormError() {
      formError.textContent = "";
      formError.classList.remove("show");
    }

    function showFormError(msg) {
      formError.textContent = msg;
      formError.classList.add("show");
    }

    function setFieldError(name, msg) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const field = input.closest(".field");
      field.classList.add("invalid");
      const err = field.querySelector(".error");
      if (err) err.textContent = msg;
    }

    // Validasi sisi klien
    function validate() {
      clearErrors();
      let ok = true;
      const v = (n) => form.querySelector(`[name="${n}"]`).value.trim();

      if (!/^\d{4}-\d{2}-\d{2}$/.test(v("tanggal"))) { setFieldError("tanggal", "Tanggal wajib diisi."); ok = false; }
      if (!/^\d{2}:\d{2}$/.test(v("jam_mulai"))) { setFieldError("jam_mulai", "Jam mulai wajib diisi."); ok = false; }
      if (!/^\d{2}:\d{2}$/.test(v("jam_selesai"))) { setFieldError("jam_selesai", "Jam selesai wajib diisi."); ok = false; }
      else if (/^\d{2}:\d{2}$/.test(v("jam_mulai")) && v("jam_selesai") <= v("jam_mulai")) { setFieldError("jam_selesai", "Jam selesai harus lebih besar dari jam mulai."); ok = false; }
      if (!v("kelas")) { setFieldError("kelas", "Pilih kelas."); ok = false; }
      if (!v("mapel") || v("mapel").length > 100) { setFieldError("mapel", "Wajib diisi, maks 100 karakter."); ok = false; }
      if (!v("materi") || v("materi").length > 300) { setFieldError("materi", "Wajib diisi, maks 300 karakter."); ok = false; }
      ["hadir", "sakit", "izin", "alpa"].forEach((n) => {
        const num = Number(v(n));
        if (v(n) === "" || !Number.isInteger(num) || num < 0) {
          setFieldError(n, "Harus bilangan bulat ≥ 0.");
          ok = false;
        }
      });
      if (v("tugas").length > 300) { setFieldError("tugas", "Maks 300 karakter."); ok = false; }
      if (v("evaluasi").length > 300) { setFieldError("evaluasi", "Maks 300 karakter."); ok = false; }
      if (v("keterangan").length > 500) { setFieldError("keterangan", "Maks 500 karakter."); ok = false; }

      return ok;
    }

    // Kirim data
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      hideFormError();
      if (!validate()) return;

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";

      const payload = {
        tanggal: form.tanggal.value.trim(),
        jam_mulai: form.jam_mulai.value.trim(),
        jam_selesai: form.jam_selesai.value.trim(),
        kelas: form.kelas.value.trim(),
        mapel: form.mapel.value.trim(),
        materi: form.materi.value.trim(),
        hadir: Number(form.hadir.value),
        sakit: Number(form.sakit.value),
        izin: Number(form.izin.value),
        alpa: Number(form.alpa.value),
        tugas: form.tugas.value.trim(),
        evaluasi: form.evaluasi.value.trim(),
        keterangan: form.keterangan.value.trim(),
      };

      try {
        const url = editingId ? `/api/jurnal/${editingId}` : "/api/jurnal";
        const method = editingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.ok) {
          closeModal();
          if (!editingId) currentPage = 1;
          loadJurnal();
          document.dispatchEvent(new Event("daftarhadir:reload"));
          return;
        }

        if (data.fieldErrors) {
          Object.entries(data.fieldErrors).forEach(([k, msg]) => setFieldError(k, msg));
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    });

    // Muat daftar jurnal dari server
    async function loadJurnal() {
      if (!tbody) return;
      try {
        const res = await fetch("/api/jurnal");
        if (res.status === 401) { location.replace("/"); return; }
        const data = await res.json();
        // Entri daftar hadir yang tidak dicentang "Input ke Jurnal" tidak ditampilkan di sini.
        const rows = (data.data || []).filter((r) => Number(r.input_jurnal) !== 0);

        jurnalRows = rows;
        populateYears();

        const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
        if (currentPage > totalPages) currentPage = totalPages;
        if (currentPage < 1) currentPage = 1;

        renderJurnalPage();
      } catch {
        tbody.innerHTML = '<tr><td colspan="14" class="empty-row">Gagal memuat data.</td></tr>';
        if (pagination) pagination.innerHTML = "";
      }
    }

    // Tampilkan satu halaman data + navigasi
    function renderJurnalPage() {
      if (!tbody) return;
      const rows = getFilteredRows();
      const total = rows.length;

      if (jurnalRows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="14" class="empty-row">Belum ada data jurnal. Tambahkan melalui halaman Daftar Hadir.</td></tr>';
        if (pagination) pagination.innerHTML = "";
        return;
      }
      if (total === 0) {
        tbody.innerHTML = '<tr><td colspan="14" class="empty-row">Tidak ada data jurnal pada bulan/tahun terpilih.</td></tr>';
        if (pagination) pagination.innerHTML = "";
        return;
      }

      // Saat filter bulan/tahun aktif: tampilkan semua hasil tanpa paging.
      const isFiltered = !!((monthSel && monthSel.value) || (yearSel && yearSel.value));
      let totalPages = Math.ceil(total / PAGE_SIZE);
      if (currentPage > totalPages) currentPage = totalPages;
      const start = isFiltered ? 0 : (currentPage - 1) * PAGE_SIZE;
      const pageRows = isFiltered ? rows : rows.slice(start, start + PAGE_SIZE);

      tbody.innerHTML = pageRows
        .map(
          (r, i) => `<tr>
              <td>${start + i + 1}</td>
              <td>${formatTanggal(r.tanggal)}</td>
              <td>${escapeHtml(formatJamRange(r))}</td>
              <td>${escapeHtml(r.kelas)}</td>
              <td>${escapeHtml(r.mapel)}</td>
              <td>${escapeHtml(r.materi)}</td>
              <td>${Number(r.hadir)}</td>
              <td>${Number(r.sakit)}</td>
              <td>${Number(r.izin)}</td>
              <td>${Number(r.alpa)}</td>
              <td>${escapeHtml(r.tugas || "-")}</td>
              <td>${escapeHtml(r.evaluasi || "-")}</td>
              <td>${escapeHtml(r.keterangan || "-")}</td>
              <td class="cell-actions">
                <button type="button" class="btn-edit" data-id="${r.id}" title="Edit" aria-label="Edit">✏️</button>
                <button type="button" class="btn-delete" data-id="${r.id}" title="Hapus" aria-label="Hapus">🗑️</button>
              </td>
            </tr>`
        )
        .join("");

      // pasang handler tombol Edit & Hapus
      tbody.querySelectorAll(".btn-edit").forEach((btn) => {
        btn.addEventListener("click", function () {
          const row = jurnalRows.find((x) => x.id === Number(btn.dataset.id));
          if (row) openEdit(row);
        });
      });
      tbody.querySelectorAll(".btn-delete").forEach((btn) => {
        btn.addEventListener("click", function () {
          const row = jurnalRows.find((x) => x.id === Number(btn.dataset.id));
          if (row) deleteJurnal(row);
        });
      });

      renderPagination(isFiltered ? 0 : totalPages);
    }

    // Bangun tombol navigasi halaman: Sebelumnya, nomor halaman, Berikutnya
    function renderPagination(totalPages) {
      if (!pagination) return;
      if (totalPages <= 1) { pagination.innerHTML = ""; return; }

      const parts = [];
      const btn = (label, page, opts) =>
        `<button type="button" class="page-btn${opts.active ? " active" : ""}"${opts.disabled ? " disabled" : ""} data-page="${page}">${label}</button>`;

      parts.push(btn("‹ Sebelumnya", currentPage - 1, { active: false, disabled: currentPage === 1 }));

      const pages = pageList(currentPage, totalPages);
      pages.forEach((p) => {
        if (p === "...") parts.push('<span class="page-ellipsis">…</span>');
        else parts.push(btn(String(p), p, { active: p === currentPage, disabled: false }));
      });

      parts.push(btn("Berikutnya ›", currentPage + 1, { active: false, disabled: currentPage === totalPages }));

      pagination.innerHTML = parts.join("");

      pagination.querySelectorAll(".page-btn").forEach((b) => {
        if (b.disabled) return;
        b.addEventListener("click", function () {
          const p = Number(b.dataset.page);
          if (p >= 1 && p <= totalPages && p !== currentPage) {
            currentPage = p;
            renderJurnalPage();
          }
        });
      });
    }

    // Daftar nomor halaman dengan elipsis (mis. 1 2 … 5 6 7 … 10 11)
    function pageList(current, total) {
      if (total <= 7) {
        return Array.from({ length: total }, (_, i) => i + 1);
      }
      const set = new Set([1, 2, current - 1, current, current + 1, total - 1, total]);
      const sorted = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
      const out = [];
      let prev = 0;
      for (const n of sorted) {
        if (prev && n - prev > 1) out.push("...");
        out.push(n);
        prev = n;
      }
      return out;
    }

    // Hapus data jurnal (dengan konfirmasi)
    async function deleteJurnal(row) {
      const label = `${row.tanggal} / ${row.kelas} / ${row.mapel}`;
      if (!confirm(`Hapus jurnal "${label}"?\nTindakan ini tidak dapat dibatalkan.`)) return;

      try {
        const res = await fetch(`/api/jurnal/${row.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          loadJurnal();
          document.dispatchEvent(new Event("daftarhadir:reload"));
          return;
        }
        if (res.status === 401) { location.replace("/"); return; }
        alert(data.message || "Gagal menghapus data.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }

    // Format tanggal YYYY-MM-DD -> dd/mm/yyyy
    function formatTanggal(s) {
      if (!s) return "-";
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m) return s;
      return `${m[3]}/${m[2]}/${m[1]}`;
    }

    // Muat ulang tabel saat ada entri baru dari halaman Daftar Hadir
    document.addEventListener("jurnal:reload", loadJurnal);

    loadJurnal();
  }

  // ---------- Pengaturan: Manajemen User ----------
  function initUsers() {
    const modal = document.getElementById("userModal");
    const openBtn = document.getElementById("btnAddUser");
    const closeBtn = document.getElementById("userModalClose");
    const cancelBtn = document.getElementById("userCancel");
    const form = document.getElementById("userForm");
    const formError = document.getElementById("userFormError");
    const submitBtn = document.getElementById("userSubmit");
    const tbody = document.getElementById("userBody");
    const pager = createPager("usersPagination", renderUsers);

    if (!modal || !openBtn || !form) return;

    let editingId = null;
    let userRows = [];

    function openModal(title) {
      modal.querySelector(".modal-header h3").textContent = title;
      modal.classList.add("show");
      modal.setAttribute("aria-hidden", "false");
      setTimeout(() => document.getElementById("u_name").focus(), 50);
    }

    openBtn.addEventListener("click", function () {
      editingId = null;
      form.reset();
      clearErrors();
      hideFormError();
      submitBtn.textContent = "Simpan";
      const passReq = document.getElementById("u_pass_req");
      if (passReq) passReq.style.display = "";
      form.password.placeholder = "Minimal 6 karakter";
      openModal("Tambah User");
    });

    function openEdit(row) {
      editingId = row.id;
      clearErrors();
      hideFormError();
      form.name.value = row.name;
      form.email.value = row.email;
      form.password.value = "";
      form.role.value = row.role;
      submitBtn.textContent = "Simpan Perubahan";
      const passReq = document.getElementById("u_pass_req");
      if (passReq) passReq.style.display = "none";
      form.password.placeholder = "Kosongkan jika tidak mengubah kata sandi";
      openModal("Edit User");
    }

    function closeModal() {
      modal.classList.remove("show");
      modal.setAttribute("aria-hidden", "true");
    }
    closeBtn.addEventListener("click", closeModal);
    cancelBtn.addEventListener("click", closeModal);
    modal.addEventListener("click", function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("show")) closeModal();
    });

    function clearErrors() {
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
    }
    function hideFormError() {
      formError.textContent = "";
      formError.classList.remove("show");
    }
    function showFormError(msg) {
      formError.textContent = msg;
      formError.classList.add("show");
    }
    function setFieldError(name, msg) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const field = input.closest(".field");
      field.classList.add("invalid");
      const err = field.querySelector(".error");
      if (err) err.textContent = msg;
    }

    function validate() {
      clearErrors();
      let ok = true;
      const v = (n) => form.querySelector(`[name="${n}"]`).value.trim();
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!v("name") || v("name").length > 100) { setFieldError("name", "Nama wajib diisi, maks 100 karakter."); ok = false; }
      if (!emailRe.test(v("email"))) { setFieldError("email", "Format email tidak valid."); ok = false; }
      const pass = form.password.value;
      if (pass && pass.length < 6) { setFieldError("password", "Kata sandi minimal 6 karakter."); ok = false; }
      if (!editingId && pass.length < 6) { setFieldError("password", "Kata sandi minimal 6 karakter."); ok = false; }
      if (!["guru", "administrator"].includes(v("role"))) { setFieldError("role", "Pilih role."); ok = false; }

      return ok;
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      hideFormError();
      if (!validate()) return;

      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";

      const payload = {
        name: form.name.value.trim(),
        email: form.email.value.trim(),
        password: form.password.value,
        role: form.role.value,
      };

      try {
        const url = editingId ? `/api/users/${editingId}` : "/api/users";
        const method = editingId ? "PUT" : "POST";
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.ok) {
          closeModal();
          loadUsers();
          return;
        }
        if (data.fieldErrors) {
          Object.entries(data.fieldErrors).forEach(([k, msg]) => setFieldError(k, msg));
        }
        showFormError(data.message || "Gagal menyimpan. Coba lagi.");
      } catch {
        showFormError("Tidak dapat terhubung ke server.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editingId ? "Simpan Perubahan" : "Simpan";
      }
    });

    async function loadUsers() {
      if (!tbody) return;
      try {
        const res = await fetch("/api/users");
        if (res.status === 401) { location.replace("/"); return; }
        if (res.status === 403) {
          tbody.innerHTML = '<tr><td colspan="5" class="empty-row">Hanya administrator yang dapat mengelola user.</td></tr>';
          return;
        }
        const data = await res.json();
        userRows = data.data || [];
        renderUsers();
      } catch {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-row">Gagal memuat data.</td></tr>';
      }
    }

    function renderUsers() {
      if (!tbody) return;
      if (!userRows.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-row">Belum ada user. Klik "+ Tambah User" untuk menambah.</td></tr>';
        pager.render(0);
        return;
      }
      pager.render(userRows.length);
      tbody.innerHTML = pager.slice(userRows)
        .map((r, i) => `<tr>
            <td>${pager.offset() + i + 1}</td>
            <td>${escapeHtml(r.name)}</td>
            <td>${escapeHtml(r.email)}</td>
            <td><span class="role-badge ${escapeHtml(r.role)}">${escapeHtml(r.role)}</span></td>
            <td class="cell-actions">
              <button type="button" class="btn-edit" data-id="${r.id}">✏️ Edit</button>
              <button type="button" class="btn-delete" data-id="${r.id}">🗑️ Hapus</button>
            </td>
          </tr>`)
        .join("");

      tbody.querySelectorAll(".btn-edit").forEach((btn) => {
        btn.addEventListener("click", function () {
          const row = userRows.find((x) => x.id === Number(btn.dataset.id));
          if (row) openEdit(row);
        });
      });
      tbody.querySelectorAll(".btn-delete").forEach((btn) => {
        btn.addEventListener("click", function () {
          const row = userRows.find((x) => x.id === Number(btn.dataset.id));
          if (row) deleteUser(row);
        });
      });
    }

    async function deleteUser(row) {
      if (row.id === currentUser.id) {
        alert("Tidak dapat menghapus akun sendiri.");
        return;
      }
      if (!confirm(`Hapus user "${row.name}" (${row.email})?\nSemua data miliknya juga akan ikut terhapus.`)) return;

      try {
        const res = await fetch(`/api/users/${row.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          loadUsers();
          return;
        }
        if (res.status === 401) { location.replace("/"); return; }
        alert(data.message || "Gagal menghapus user.");
      } catch {
        alert("Tidak dapat terhubung ke server.");
      }
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      })[c]);
    }

    loadUsers();
  }

  // ---------- Profil pengguna ----------
  function initProfile() {
    const form = document.getElementById("profileForm");
    if (!form) return;
    const statusChip = document.getElementById("profileStatus");
    const hint = document.getElementById("profileHint");
    const formError = document.getElementById("profileFormError");
    const submitBtn = document.getElementById("profileSubmit");
    const editBtn = document.getElementById("profileEdit");
    const cancelBtn = document.getElementById("profileCancel");
    const fields = ["sekolah", "nama_guru", "nip", "nama_kepsek", "nip_kepsek", "alamat"];
    const labels = {
      sekolah: "Sekolah",
      nama_guru: "Nama Guru",
      nip: "NIP/NIPPPK",
      nama_kepsek: "Nama KepSek",
      nip_kepsek: "NIP KepSek",
      alamat: "Alamat",
    };

    let hasProfile = false;

    function setMode(mode) {
      const locked = mode === "view";
      fields.forEach((n) => { form.elements[n].disabled = locked; });
      submitBtn.hidden = locked;
      editBtn.hidden = mode !== "view";
      cancelBtn.hidden = mode !== "edit";
      statusChip.hidden = !hasProfile;
      hint.textContent = hasProfile
        ? "Data profil sudah tersimpan. Klik Edit untuk mengubah."
        : "Data profil hanya dapat diisi satu kali. Setelah tersimpan, gunakan tombol Edit untuk mengubahnya.";
      submitBtn.textContent = mode === "edit" ? "Simpan Perubahan" : "Simpan Profil";
    }

    function fill(row) {
      fields.forEach((n) => { form.elements[n].value = row[n] || ""; });
    }

    function clearErrors() {
      form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
      form.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
      formError.textContent = "";
      formError.classList.remove("show");
    }

    function setFieldError(name, msg) {
      const input = form.querySelector(`[name="${name}"]`);
      if (!input) return;
      const field = input.closest(".field");
      field.classList.add("invalid");
      const err = field.querySelector(".error");
      if (err) err.textContent = msg;
    }

    function validate() {
      clearErrors();
      let ok = true;
      fields.forEach((n) => {
        if (!form.elements[n].value.trim()) {
          setFieldError(n, labels[n] + " wajib diisi.");
          ok = false;
        }
      });
      return ok;
    }

    editBtn.addEventListener("click", () => setMode("edit"));
    cancelBtn.addEventListener("click", () => loadProfile());

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!validate()) return;

      submitBtn.disabled = true;
      const payload = {};
      fields.forEach((n) => { payload[n] = form.elements[n].value.trim(); });

      try {
        const res = await fetch("/api/profile", {
          method: hasProfile ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.status === 401) { location.replace("/"); return; }
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.ok) {
          hasProfile = true;
          fill(data.data || payload);
          setMode("view");
          return;
        }
        if (data.fieldErrors) {
          Object.entries(data.fieldErrors).forEach(([k, msg]) => setFieldError(k, msg));
        }
        formError.textContent = data.message || "Gagal menyimpan profil. Coba lagi.";
        formError.classList.add("show");
      } catch {
        formError.textContent = "Tidak dapat terhubung ke server.";
        formError.classList.add("show");
      } finally {
        submitBtn.disabled = false;
      }
    });

    async function loadProfile() {
      clearErrors();
      try {
        const res = await fetch("/api/profile");
        if (res.status === 401) { location.replace("/"); return; }
        const data = await res.json();
        if (data.data) {
          hasProfile = true;
          fill(data.data);
          setMode("view");
        } else {
          hasProfile = false;
          form.reset();
          setMode("create");
        }
      } catch {
        formError.textContent = "Gagal memuat profil.";
        formError.classList.add("show");
      }
    }

    loadProfile();
  }

  // ---------- Init ----------
  (async function init() {
    if (await loadSession()) {
      if (isAdmin()) initUsers();
      initProfile();
      navigate();
    }
  })();
})();
