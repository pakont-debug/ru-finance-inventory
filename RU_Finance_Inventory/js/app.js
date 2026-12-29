/**
 * ระบบควบคุมการเบิก-จ่ายวัสดุ งานการเงิน กองคลัง (ม.ร.)
 * Main SPA Controller — Mobile-First Requester Flow + PIN-Locked Admin Console
 */
(function (global) {
  "use strict";

  const state = {
    db: { skus: [], lots: [], issues: [], receives: [], audits: [], requesters: [], mode: "demo" },
    view: "home",
    galleryCat: "ALL",
    gallerySearch: "",
    adminTab: "dashboard",
    adminPin: "",
    adminUnlocked: false,
    issueFilter: "รออนุมัติ",
    issuePerson: "",
    reqQuery: "",
    photoFilter: "MISSING",
    photoSearch: "",
    labelCat: "ALL",
    labelCols: 2,
    dashOpenCats: {},
    dashOpenSkus: {},
    dashQuery: {},
    dashLowOnly: {},
    dashFocusCat: "",
    dashFocusPos: 0,
    selectedLabelSkus: new Set(),
    selectedApproveIds: new Set(),
    pendingApproveQueue: [],
    activeSku: null,
    activeMethod: "Gallery",
    pendingPhotoSku: null,
    pendingApproveIssueId: null,
    initialSkuParam: ""
  };

  const $ = (id) => document.getElementById(id);

  // =========================================================================
  // Initialization
  // =========================================================================
  document.addEventListener("DOMContentLoaded", function () {
    const params = new URLSearchParams(window.location.search);
    state.initialSkuParam = (params.get("sku") || "").trim();

    bindRequesterCombos();
    bindGlobalEvents();
    loadData(true);
  });

  function activeRequesters() {
    return (state.db.requesters || []).filter(function (r) {
      return String(r.status || "").trim().toLowerCase() === "active";
    });
  }

  function requesterLabel(r) {
    if (!r) return "";
    if (r.label) return String(r.label);
    const nick = String(r.nick || "").trim();
    const fullName = String(r.fullName || "").trim();
    if (!nick) return "";
    return fullName ? nick + " (" + fullName + ")" : nick;
  }

  function issueRequesterText(r) {
    const nick = String(r.requesterNick || r.Requester_Nick || "").trim();
    const fullName = String(r.requesterFull || r.Requester_Full || "").trim();
    if (nick && fullName) return nick + " (" + fullName + ")";
    if (nick) return nick;
    return String(r.requesterName || r.Requester || "").trim();
  }

  function findRequesterByLabel(label) {
    const text = String(label || "").trim();
    if (!text) return null;
    return activeRequesters().find(function (r) { return requesterLabel(r) === text; }) || null;
  }

  function restoreRequesterInput(inputId) {
    const input = $(inputId);
    if (!input) return;
    const last = localStorage.getItem("ru_fin_last_requester") || "";
    const found = findRequesterByLabel(last);
    input.value = found ? requesterLabel(found) : "";
  }

  function selectedRequester(inputId) {
    const input = $(inputId);
    if (!input) return null;
    return findRequesterByLabel(input.value);
  }

  function bindRequesterCombo(inputId, menuId) {
    const input = $(inputId);
    const menu = $(menuId);
    if (!input || !menu || input.dataset.bound === "1") return;
    input.dataset.bound = "1";
    let hi = -1;

    function closeMenu() {
      menu.classList.add("hidden");
      input.setAttribute("aria-expanded", "false");
    }

    function choose(label) {
      const found = findRequesterByLabel(label);
      input.value = found ? requesterLabel(found) : "";
      hi = -1;
      closeMenu();
    }

    function renderMenu() {
      const q = findRequesterByLabel(input.value) ? "" : input.value.trim().toLowerCase();
      const items = activeRequesters().filter(function (r) {
        if (!q) return true;
        const blob = (String(r.nick || "") + " " + String(r.fullName || "") + " " + requesterLabel(r)).toLowerCase();
        return blob.indexOf(q) >= 0;
      });
      if (!items.length) {
        menu.innerHTML = '<li class="req-empty">ไม่พบชื่อในรายชื่อผู้เบิก</li>';
      } else {
        menu.innerHTML = items
          .map(function (r, i) {
            return (
              '<li class="req-option' +
              (i === hi ? " active" : "") +
              '" role="option" data-label="' +
              Utils.escapeHtml(requesterLabel(r)) +
              '">' +
              Utils.escapeHtml(requesterLabel(r)) +
              "</li>"
            );
          })
          .join("");
        menu.querySelectorAll(".req-option").forEach(function (li) {
          li.addEventListener("mousedown", function (ev) {
            ev.preventDefault();
            choose(li.getAttribute("data-label"));
          });
        });
      }
      menu.classList.remove("hidden");
      input.setAttribute("aria-expanded", "true");
    }
    input.addEventListener("click", function () { if (menu.classList.contains("hidden")) renderMenu(); });

    input.addEventListener("focus", function () {
      hi = -1;
      renderMenu();
    });
    input.addEventListener("input", function () {
      hi = -1;
      renderMenu();
    });
    input.addEventListener("blur", function () {
      const found = findRequesterByLabel(input.value);
      input.value = found ? requesterLabel(found) : "";
      closeMenu();
    });
    input.addEventListener("keydown", function (ev) {
      const options = Array.from(menu.querySelectorAll(".req-option"));
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (menu.classList.contains("hidden")) renderMenu();
        hi = Math.min(options.length - 1, hi + 1);
        renderMenu();
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        hi = Math.max(0, hi - 1);
        renderMenu();
      } else if (ev.key === "Enter" && !menu.classList.contains("hidden") && options[hi]) {
        ev.preventDefault();
        choose(options[hi].getAttribute("data-label"));
      } else if (ev.key === "Escape") {
        closeMenu();
      }
    });
  }

  function bindRequesterCombos() {
    bindRequesterCombo("select-requester", "menu-requester");
    bindRequesterCombo("manual-requester", "menu-manual");
  }

  function populateManualSkuDropdown() {
    const opts =
      '<option value="">-- ไม่ระบุ / ให้เจ้าหน้าที่จับคู่ภายหลัง --</option>' +
      state.db.skus
        .map(function (s) {
          return (
            '<option value="' +
            Utils.escapeHtml(s.SKU) +
            '">' +
            Utils.escapeHtml(s.SKU + " — " + s.Item_Name) +
            "</option>"
          );
        })
        .join("");
    $("manual-sku-opt").innerHTML = opts;
  }

  async function loadData(isFirstLoad) {
    try {
      const db = await Api.getAll();
      state.db = db;
      // ล้างรายการที่ติ๊กไว้ซึ่งถูกอนุมัติหรือยกเลิกไปแล้ว
      const approvableSet = new Set(
        (db.issues || [])
          .filter((i) => i.Status === "รออนุมัติ" && i.SKU && i.SKU !== "MANUAL")
          .map((i) => i.Issue_ID)
      );
      Array.from(state.selectedApproveIds).forEach((id) => {
        if (!approvableSet.has(id)) state.selectedApproveIds.delete(id);
      });
      updateConnectionBadge();
      updatePendingTabBadge();
      populateManualSkuDropdown();
      renderHomeCategories();
      renderGallery();
      if (state.view === "admin" && state.adminUnlocked) {
        renderAdminTab();
      }

      // ถ้าเปิดมาจากป้าย QR (?sku=OFF-001) ให้เด้งหน้ายืนยันวัสดุนั้นตรง ๆ ทันที
      if (isFirstLoad && state.initialSkuParam) {
        const matched = findSkuByCode(state.initialSkuParam);
        if (matched) {
          openConfirmModal(matched, "QR_Scan");
        } else {
          Utils.toast("ไม่พบวัสดุรหัส: " + state.initialSkuParam, "warning");
        }
        state.initialSkuParam = "";
      }
    } catch (err) {
      Utils.toast("โหลดข้อมูลไม่สำเร็จ: " + (err.message || err), "error", 4500);
    }
  }

  function updateConnectionBadge() {
    const badge = $("conn-badge");
    if (state.db.mode === "online") {
      badge.className = "conn-badge conn-online";
      badge.textContent = "ออนไลน์";
      badge.title = "เชื่อมต่อ Google Sheets & Google Drive แล้ว";
    } else {
      badge.className = "conn-badge conn-demo";
      badge.textContent = "โหมดทดลอง";
      badge.title = "ยังไม่ได้ใส่ API_URL ใน js/config.js — กำลังเก็บข้อมูลจำลองในเครื่อง";
    }
  }

  function updatePendingTabBadge() {
    const count = state.db.issues.filter((i) => i.Status === "รออนุมัติ").length;
    const badge = $("badge-pending-tab");
    if (count > 0) {
      badge.textContent = String(count);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  function findSkuByCode(rawCode) {
    const code = Utils.extractScanCode(rawCode).toUpperCase();
    if (!code) return null;
    return (
      state.db.skus.find((s) => String(s.SKU).toUpperCase() === code) ||
      state.db.skus.find((s) => s.Barcode_Box && String(s.Barcode_Box).toUpperCase() === code) ||
      null
    );
  }

  // =========================================================================
  // Navigation
  // =========================================================================
  function navigate(targetView) {
    if (state.view === "scan" && targetView !== "scan") {
      Scanner.stop();
    }
    state.view = targetView;
    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    const el = $("view-" + targetView);
    if (el) el.classList.add("active");
    window.scrollTo({ top: 0, behavior: "instant" });

    if (targetView === "scan") {
      startScanner();
    } else if (targetView === "gallery") {
      renderGallery();
    } else if (targetView === "admin") {
      if (!state.adminUnlocked) {
        openPinModal();
        navigate("home");
        return;
      }
      renderAdminTab();
    }
  }

  // =========================================================================
  // Global Events
  // =========================================================================
  function bindGlobalEvents() {
    $("btn-brand-home").addEventListener("click", () => navigate("home"));
    $("btn-go-scan").addEventListener("click", () => navigate("scan"));
    $("btn-go-gallery").addEventListener("click", () => {
      state.galleryCat = "ALL";
      navigate("gallery");
    });
    $("btn-refresh").addEventListener("click", async () => {
      Utils.toast("กำลังรีเฟรชข้อมูล...", "info", 1400);
      await loadData(false);
    });

    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.getAttribute("data-nav")));
    });

    // Admin Toggle
    $("btn-admin-toggle").addEventListener("click", () => {
      if (state.adminUnlocked) navigate("admin");
      else openPinModal();
    });
    $("btn-admin-exit").addEventListener("click", () => navigate("home"));
    $("btn-admin-logout").addEventListener("click", () => {
      state.adminUnlocked = false;
      state.adminPin = "";
      $("btn-admin-toggle").classList.remove("unlocked");
      $("btn-admin-toggle").textContent = "🔒 เจ้าหน้าที่";
      Utils.toast("ล็อกโหมดเจ้าหน้าที่แล้ว", "info");
      navigate("home");
    });

    // Scanner Controls
    $("btn-scanner-restart").addEventListener("click", () => startScanner());
    $("form-manual-code").addEventListener("submit", (e) => {
      e.preventDefault();
      handleScannedCode($("input-scan-code").value);
    });
    document.querySelectorAll("[data-quick-sku]").forEach((chip) => {
      chip.addEventListener("click", () => handleScannedCode(chip.getAttribute("data-quick-sku")));
    });

    // Gallery Search
    $("gallery-search").addEventListener("input", (e) => {
      state.gallerySearch = e.target.value;
      $("gallery-search-clear").classList.toggle("hidden", !state.gallerySearch);
      renderGalleryGridOnly();
    });
    $("gallery-search-clear").addEventListener("click", () => {
      state.gallerySearch = "";
      $("gallery-search").value = "";
      $("gallery-search-clear").classList.add("hidden");
      renderGalleryGridOnly();
    });

    // Manual Fallback Modals
    $("btn-open-manual").addEventListener("click", openManualModal);
    $("btn-open-manual-gallery").addEventListener("click", openManualModal);
    $("btn-close-manual").addEventListener("click", () => closeModal("modal-manual"));
    $("form-manual-issue").addEventListener("submit", handleSubmitManualIssue);

    // Confirm Requisition Modal
    $("btn-close-confirm").addEventListener("click", () => closeModal("modal-confirm"));
    $("btn-qty-minus").addEventListener("click", () => adjustQty(-1));
    $("btn-qty-plus").addEventListener("click", () => adjustQty(1));
    document.querySelectorAll(".qty-chip").forEach((c) => {
      c.addEventListener("click", () => {
        $("input-qty").value = c.getAttribute("data-qty");
      });
    });
    $("form-confirm-issue").addEventListener("submit", handleSubmitConfirmIssue);
    $("btn-success-scan").addEventListener("click", () => {
      closeModal("modal-confirm");
      navigate("scan");
    });
    $("btn-success-gallery").addEventListener("click", () => {
      closeModal("modal-confirm");
      navigate("gallery");
    });
    $("btn-success-home").addEventListener("click", () => {
      closeModal("modal-confirm");
      navigate("home");
    });

    // PIN Modal
    $("btn-close-pin").addEventListener("click", () => closeModal("modal-pin"));
    $("form-pin").addEventListener("submit", handlePinSubmit);

    // SKU Edit Modal
    $("btn-close-sku-edit").addEventListener("click", () => closeModal("modal-sku-edit"));
    $("form-sku-edit").addEventListener("submit", handleSaveSkuEdit);

    // FIFO Approve Modal
    $("btn-close-fifo").addEventListener("click", () => closeModal("modal-fifo-approve"));
    $("btn-cancel-fifo").addEventListener("click", () => closeModal("modal-fifo-approve"));
    $("btn-confirm-fifo").addEventListener("click", handleConfirmFifoApprove);

    // Admin Tabs
    document.querySelectorAll(".admin-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.adminTab = tab.getAttribute("data-admin-tab");
        document.querySelectorAll(".admin-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        renderAdminTab();
      });
    });

    // Hidden file input for Admin camera photo upload
    $("admin-photo-input").addEventListener("change", handlePhotoFileSelected);

    // Backdrop tap to close modals
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.classList.add("hidden");
      });
    });
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  // =========================================================================
  // Home View
  // =========================================================================
  function renderHomeCategories() {
    const grid = $("home-cat-grid");
    const cats = (global.APP_CONFIG && global.APP_CONFIG.CATEGORIES) || [];
    grid.innerHTML = cats
      .map((c) => {
        const count = state.db.skus.filter((s) => s.Category === c.id).length;
        return (
          '<button type="button" class="home-cat-card" data-home-cat="' +
          Utils.escapeHtml(c.id) +
          '">' +
          '<span class="home-cat-icon">' +
          c.icon +
          "</span>" +
          '<div><div class="home-cat-name">' +
          Utils.escapeHtml(c.short) +
          '</div><div class="home-cat-count">' +
          count +
          " รายการ</div></div>" +
          "</button>"
        );
      })
      .join("");

    grid.querySelectorAll("[data-home-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.galleryCat = btn.getAttribute("data-home-cat");
        navigate("gallery");
      });
    });
  }

  // =========================================================================
  // Scanner View
  // =========================================================================
  async function startScanner() {
    $("scanner-status").textContent = "กำลังเปิดกล้อง...";
    const ok = await Scanner.start(
      "qr-reader",
      (decodedText) => {
        $("scanner-status").textContent = "สแกนติด: " + decodedText;
        handleScannedCode(decodedText);
      },
      (errMsg) => {
        $("scanner-status").textContent = errMsg;
      }
    );
    if (ok) {
      $("scanner-status").textContent = "เล็งกล้องไปที่ QR ป้ายหน้าตู้ หรือบาร์โค้ดกล่อง";
    }
  }

  function handleScannedCode(raw) {
    const clean = Utils.extractScanCode(raw);
    if (!clean) {
      Utils.toast("กรุณากรอกรหัส SKU หรือบาร์โค้ด", "warning");
      return;
    }
    const found = findSkuByCode(clean);
    if (!found) {
      Utils.toast("ไม่พบวัสดุรหัส \"" + clean + "\" — ลองเลือกจากรูปหรือกรอกมือ", "error", 3800);
      return;
    }
    $("input-scan-code").value = "";
    openConfirmModal(found, "QR_Scan");
  }

  // =========================================================================
  // Gallery View (2 columns on mobile, NO lot/price clutter!)
  // =========================================================================
  function renderGallery() {
    const tabsEl = $("gallery-cat-tabs");
    const cats = (global.APP_CONFIG && global.APP_CONFIG.CATEGORIES) || [];
    const allTabs = [{ id: "ALL", label: "ทั้งหมด", icon: "📦" }].concat(
      cats.map((c) => ({ id: c.id, label: c.short, icon: c.icon }))
    );

    tabsEl.innerHTML = allTabs
      .map(
        (t) =>
          '<button type="button" class="cat-tab ' +
          (state.galleryCat === t.id ? "active" : "") +
          '" data-gcat="' +
          Utils.escapeHtml(t.id) +
          '">' +
          t.icon +
          " " +
          Utils.escapeHtml(t.label) +
          "</button>"
      )
      .join("");

    tabsEl.querySelectorAll("[data-gcat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.galleryCat = btn.getAttribute("data-gcat");
        tabsEl.querySelectorAll(".cat-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderGalleryGridOnly();
      });
    });

    renderGalleryGridOnly();
  }

  function renderGalleryGridOnly() {
    const q = state.gallerySearch.trim().toLowerCase();
    const filtered = state.db.skus.filter((s) => {
      if (state.galleryCat !== "ALL" && s.Category !== state.galleryCat) return false;
      if (q) {
        const hay = (s.Item_Name + " " + s.SKU + " " + (s.Barcode_Box || "")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $("gallery-count").textContent = "แสดง " + filtered.length + " รายการ";

    const grid = $("gallery-grid");
    if (filtered.length === 0) {
      grid.innerHTML =
        '<div class="empty-state" style="grid-column:1/-1;">ไม่พบวัสดุที่ค้นหา<br><small>ลองเปลี่ยนคำค้นหา หรือกดกรอกมือด้านล่าง</small></div>';
      return;
    }

    grid.innerHTML = filtered
      .map((s) => {
        const imgUrl = Utils.normalizeImageUrl(s.Image_URL);
        const catMeta = Utils.getCategoryMeta(s.Category);
        const stInfo = statusBadgeMeta(s.Status);
        const isOut = Number(s.Total_Balance) <= 0;
        const thumb = imgUrl
          ? '<img src="' + Utils.escapeHtml(imgUrl) + '" alt="' + Utils.escapeHtml(s.Item_Name) + '" loading="lazy" />'
          : '<span class="item-placeholder-icon">' + catMeta.icon + "</span>";

        return (
          '<button type="button" class="item-card ' +
          (isOut ? "out-of-stock" : "") +
          '" data-pick-sku="' +
          Utils.escapeHtml(s.SKU) +
          '">' +
          '<div class="item-thumb">' +
          thumb +
          '<span class="item-placeholder-sku">' +
          Utils.escapeHtml(s.SKU) +
          "</span></div>" +
          '<div class="item-body">' +
          '<div class="item-name">' +
          Utils.escapeHtml(s.Item_Name) +
          "</div>" +
          '<div class="item-footer">' +
          '<span class="status-pill ' +
          stInfo.cls +
          '">' +
          stInfo.dot +
          " " +
          Utils.escapeHtml(s.Status) +
          "</span>" +
          '<span style="font-size:12px;font-weight:700;color:#475569;">' +
          Utils.formatInt(s.Total_Balance) +
          " " +
          Utils.escapeHtml(s.Unit) +
          "</span>" +
          "</div></div></button>"
        );
      })
      .join("");

    grid.querySelectorAll("[data-pick-sku]").forEach((card) => {
      card.addEventListener("click", () => {
        const skuObj = state.db.skus.find((x) => x.SKU === card.getAttribute("data-pick-sku"));
        if (skuObj) openConfirmModal(skuObj, "Gallery");
      });
    });
  }

  function statusBadgeMeta(status) {
    if (status === "ปกติ") return { cls: "status-normal", dot: "🟢" };
    if (status === "ใกล้หมด") return { cls: "status-low", dot: "🟡" };
    return { cls: "status-out", dot: "🔴" };
  }

  // =========================================================================
  // 1-Screen Requisition Confirm Modal
  // =========================================================================
  function openConfirmModal(skuObj, method) {
    state.activeSku = skuObj;
    state.activeMethod = method || "Gallery";

    const imgUrl = Utils.normalizeImageUrl(skuObj.Image_URL);
    const catMeta = Utils.getCategoryMeta(skuObj.Category);
    const stInfo = statusBadgeMeta(skuObj.Status);

    $("confirm-thumb").innerHTML = imgUrl
      ? '<img src="' + Utils.escapeHtml(imgUrl) + '" alt="' + Utils.escapeHtml(skuObj.Item_Name) + '" />'
      : catMeta.icon;
    $("confirm-sku").textContent = skuObj.SKU;
    $("confirm-status-badge").className = "status-pill " + stInfo.cls;
    $("confirm-status-badge").textContent = stInfo.dot + " " + skuObj.Status;
    $("confirm-item-name").textContent = skuObj.Item_Name;
    $("confirm-unit").textContent = skuObj.Unit;
    $("confirm-stock-text").textContent =
      "คงเหลือ " + Utils.formatInt(skuObj.Total_Balance) + " " + skuObj.Unit;

    $("input-qty").value = "1";
    $("input-issue-note").value = "";
    $("confirm-out-warning").classList.toggle("hidden", Number(skuObj.Total_Balance) > 0);

    restoreRequesterInput("select-requester");

    $("confirm-step-form").classList.remove("hidden");
    $("confirm-step-success").classList.add("hidden");
    $("modal-confirm").classList.remove("hidden");
  }

  function adjustQty(delta) {
    const cur = parseInt($("input-qty").value, 10) || 1;
    $("input-qty").value = String(Math.max(1, cur + delta));
  }

  async function handleSubmitConfirmIssue(e) {
    e.preventDefault();
    if (!state.activeSku) return;

    const qty = parseInt($("input-qty").value, 10) || 0;
    const picked = selectedRequester("select-requester");
    if (qty <= 0) {
      Utils.toast("จำนวนที่เบิกต้องอย่างน้อย 1", "warning");
      return;
    }
    if (!picked) {
      Utils.toast("กรุณาเลือกชื่อผู้เบิกจากรายชื่อ", "warning");
      return;
    }

    const btn = $("btn-submit-issue");
    btn.disabled = true;
    btn.textContent = "กำลังบันทึก...";

    try {
      const res = await Api.submitIssue({
        sku: state.activeSku.SKU,
        itemName: state.activeSku.Item_Name,
        qty: qty,
        requesterName: requesterLabel(picked),
        requesterNick: picked.nick,
        requesterFull: picked.fullName || "",
        method: state.activeMethod,
        note: $("input-issue-note").value.trim()
      });

      localStorage.setItem("ru_fin_last_requester", requesterLabel(picked));

      $("success-summary").innerHTML =
        "<div><strong>รหัสใบเบิก:</strong> " +
        Utils.escapeHtml(res.issueId || "-") +
        "</div>" +
        "<div><strong>วัสดุ:</strong> " +
        Utils.escapeHtml(state.activeSku.Item_Name) +
        " (" +
        Utils.escapeHtml(state.activeSku.SKU) +
        ")</div>" +
        "<div><strong>จำนวน:</strong> " +
        qty +
        " " +
        Utils.escapeHtml(state.activeSku.Unit) +
        "</div>" +
        "<div><strong>ผู้เบิก:</strong> " +
        Utils.escapeHtml(requesterLabel(picked)) +
        "</div>" +
        "<div><strong>ช่องทาง:</strong> " +
        Utils.escapeHtml(state.activeMethod) +
        "</div>";

      $("confirm-step-form").classList.add("hidden");
      $("confirm-step-success").classList.remove("hidden");
      Utils.toast("ส่งรายการเบิกสำเร็จ!", "success");
      await loadData(false);
    } catch (err) {
      Utils.toast("บันทึกไม่สำเร็จ: " + (err.message || err), "error", 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = "✅ ยืนยันการเบิก";
    }
  }

  // =========================================================================
  // Manual Fallback Modal
  // =========================================================================
  function openManualModal() {
    $("form-manual-issue").reset();
    $("manual-qty").value = "1";
    restoreRequesterInput("manual-requester");
    $("modal-manual").classList.remove("hidden");
  }

  async function handleSubmitManualIssue(e) {
    e.preventDefault();
    const itemName = $("manual-item-name").value.trim();
    const skuCode = $("manual-sku-opt").value;
    const qty = parseInt($("manual-qty").value, 10) || 1;
    const picked = selectedRequester("manual-requester");
    const note = $("manual-note").value.trim();

    if (!itemName || !picked) {
      Utils.toast("กรุณากรอกชื่อวัสดุและเลือกชื่อผู้เบิกจากรายชื่อ", "warning");
      return;
    }

    try {
      const res = await Api.submitIssue({
        sku: skuCode || "MANUAL",
        itemName: itemName,
        qty: qty,
        requesterName: requesterLabel(picked),
        requesterNick: picked.nick,
        requesterFull: picked.fullName || "",
        method: "Manual",
        note: note
      });
      localStorage.setItem("ru_fin_last_requester", requesterLabel(picked));
      closeModal("modal-manual");
      Utils.toast("ส่งคำขอกรอกมือ " + (res.issueId || "") + " (รออนุมัติ) เรียบร้อยแล้ว", "success", 3800);
      await loadData(false);
    } catch (err) {
      Utils.toast("ส่งไม่สำเร็จ: " + (err.message || err), "error");
    }
  }

  // =========================================================================
  // Admin PIN Lock
  // =========================================================================
  function openPinModal() {
    $("input-pin").value = "";
    $("pin-error").classList.add("hidden");
    $("modal-pin").classList.remove("hidden");
    setTimeout(() => $("input-pin").focus(), 150);
  }

  async function handlePinSubmit(e) {
    e.preventDefault();
    const pin = $("input-pin").value.trim();
    $("pin-error").classList.add("hidden");
    try {
      await Api.verifyPin(pin);
      state.adminUnlocked = true;
      state.adminPin = pin;
      $("btn-admin-toggle").classList.add("unlocked");
      $("btn-admin-toggle").textContent = "🛡️ เจ้าหน้าที่";
      closeModal("modal-pin");
      Utils.toast("เข้าสู่โหมดเจ้าหน้าที่เรียบร้อย", "success");
      navigate("admin");
    } catch (err) {
      $("pin-error").textContent = err.message || "รหัส PIN ไม่ถูกต้อง";
      $("pin-error").classList.remove("hidden");
    }
  }

  // =========================================================================
  // Admin Console Router
  // =========================================================================
  function renderAdminTab() {
    updatePendingTabBadge();
    const container = $("admin-panel-content");
    switch (state.adminTab) {
      case "dashboard":
        renderAdminDashboard(container);
        break;
      case "issues":
        renderAdminIssues(container);
        break;
      case "photos":
        renderAdminPhotos(container);
        break;
      case "receive":
        renderAdminReceive(container);
        break;
      case "labels":
        renderAdminLabels(container);
        break;
      case "reports":
        renderAdminReports(container);
        break;
      case "audit":
        renderAdminAudit(container);
        break;
      case "requesters":
        renderAdminRequesters(container);
        break;
    }
  }

  // ---------- TAB 1: Dashboard ----------
  function dashReceiveMap() {
    const map = {};
    (state.db.receives || []).forEach(function (rec) {
      const id = String(rec.Lot_ID || "").trim();
      if (!id) return;
      if (!map[id]) map[id] = [];
      map[id].push(rec);
    });
    return map;
  }

  function dashLotCountMap() {
    const map = {};
    (state.db.lots || []).forEach(function (lot) {
      const sku = String(lot.SKU || "").trim();
      if (!sku) return;
      map[sku] = (map[sku] || 0) + 1;
    });
    return map;
  }

  function dashSkuMatches(sku, query, lowOnly) {
    if (lowOnly && sku.Status !== "ใกล้หมด") return false;
    if (!query) return true;
    const hay = (sku.Item_Name + " " + sku.SKU + " " + (sku.Barcode_Box || "")).toLowerCase();
    return hay.indexOf(query) >= 0;
  }

  function renderDashLotRows(sku, recMap) {
    const lots = (state.db.lots || [])
      .filter(function (lot) {
        return String(lot.SKU || "").trim() === sku.SKU;
      })
      .slice()
      .sort(function (a, b) {
        return String(a.Lot_ID || "").localeCompare(String(b.Lot_ID || ""), "en", { numeric: true });
      });
    if (lots.length === 0) {
      return '<tr class="dash-lots"><td colspan="8" class="dash-empty">ไม่มีล็อตของวัสดุนี้</td></tr>';
    }
    const body = lots
      .map(function (lot) {
        const recs = recMap[String(lot.Lot_ID || "").trim()] || [];
        const dates = [];
        const pos = [];
        recs.forEach(function (rec) {
          const dateText = rec.Date ? Utils.formatThaiDateShort(rec.Date) : "";
          const po = String(rec.PO_No || "").trim();
          if (dateText && dates.indexOf(dateText) < 0) dates.push(dateText);
          if (po && pos.indexOf(po) < 0) pos.push(po);
        });
        return (
          "<tr>" +
          "<td><span class=\"sku-chip\">" +
          Utils.escapeHtml(lot.Lot_ID) +
          "</span></td>" +
          "<td>" +
          Utils.escapeHtml(dates.length ? dates.join(", ") : "—") +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(pos.length ? pos.join(", ") : "—") +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatMoney(lot.Unit_Price) +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatInt(lot.Balance_Qty) +
          " " +
          Utils.escapeHtml(lot.Unit || sku.Unit || "") +
          "</td></tr>"
        );
      })
      .join("");
    return (
      '<tr class="dash-lots"><td colspan="8">' +
      '<div class="dash-lot-label">ล็อต FIFO ของ ' +
      Utils.escapeHtml(sku.SKU) +
      "</div>" +
      '<div class="table-wrap dash-inner-wrap"><table class="data-table dash-lot-table"><thead><tr>' +
      "<th>ล็อต</th><th>วันที่รับเข้า</th><th>เลขที่ PO</th>" +
      '<th class="text-right">ราคา/หน่วย</th><th class="text-right">คงเหลือ</th>' +
      "</tr></thead><tbody>" +
      body +
      "</tbody></table></div></td></tr>"
    );
  }

  function renderDashCategoryDetail(categoryId) {
    const query = String(state.dashQuery[categoryId] || "").trim().toLowerCase();
    const lowOnly = !!state.dashLowOnly[categoryId];
    const lotCounts = dashLotCountMap();
    const recMap = dashReceiveMap();
    const skus = (state.db.skus || []).filter(function (sku) {
      return sku.Category === categoryId && dashSkuMatches(sku, query, lowOnly);
    });
    const skuHtml =
      skus.length === 0
        ? '<tr><td colspan="8" class="dash-empty">ไม่พบวัสดุตามเงื่อนไขในหมวดนี้</td></tr>'
        : skus
            .map(function (sku) {
              const open = !!state.dashOpenSkus[sku.SKU];
              const imgUrl = Utils.normalizeImageUrl(sku.Image_URL);
              const catMeta = Utils.getCategoryMeta(sku.Category);
              const st = statusBadgeMeta(sku.Status);
              const thumb = imgUrl
                ? '<img class="dash-thumb" src="' +
                  Utils.escapeHtml(imgUrl) +
                  '" alt="" loading="lazy" />'
                : '<span class="dash-thumb dash-thumb-empty">' + catMeta.icon + "</span>";
              const row =
                '<tr class="dash-sku" data-dash-sku="' +
                Utils.escapeHtml(sku.SKU) +
                '" role="button" tabindex="0" aria-expanded="' +
                (open ? "true" : "false") +
                '">' +
                '<td><span class="dash-sku-lead"><span class="dash-caret" aria-hidden="true">' +
                (open ? "▾" : "▸") +
                "</span>" +
                thumb +
                "</span></td>" +
                "<td><span class=\"sku-chip\">" +
                Utils.escapeHtml(sku.SKU) +
                "</span></td>" +
                "<td>" +
                Utils.escapeHtml(sku.Item_Name) +
                "</td>" +
                "<td>" +
                Utils.escapeHtml(sku.Unit) +
                "</td>" +
                '<td class="text-right">' +
                (lotCounts[sku.SKU] || 0) +
                "</td>" +
                '<td class="text-right">' +
                Utils.formatInt(sku.Total_Balance) +
                "</td>" +
                '<td class="text-right">' +
                Utils.formatMoney(sku.Total_Value) +
                "</td>" +
                '<td><span class="status-pill ' +
                st.cls +
                '">' +
                st.dot +
                " " +
                Utils.escapeHtml(sku.Status) +
                "</span></td></tr>";
              return row + (open ? renderDashLotRows(sku, recMap) : "");
            })
            .join("");

    return (
      '<tr class="dash-detail"><td colspan="8">' +
      '<div class="dash-tools">' +
      '<input type="search" class="form-input dash-search" data-dash-search="' +
      Utils.escapeHtml(categoryId) +
      '" placeholder="ค้นหาชื่อหรือรหัสในหมวดนี้" value="' +
      Utils.escapeHtml(state.dashQuery[categoryId] || "") +
      '" />' +
      '<label class="dash-low-toggle"><input type="checkbox" data-dash-low="' +
      Utils.escapeHtml(categoryId) +
      '"' +
      (lowOnly ? " checked" : "") +
      " /> เฉพาะใกล้หมด</label>" +
      '<span class="dash-count">แสดง ' +
      skus.length +
      " รายการ</span></div>" +
      '<div class="table-wrap dash-inner-wrap"><table class="data-table dash-sku-table"><thead><tr>' +
      "<th>รูป</th><th>SKU</th><th>ชื่อวัสดุ</th><th>หน่วย</th>" +
      '<th class="text-right">จำนวนล็อต</th><th class="text-right">คงเหลือ</th>' +
      '<th class="text-right">มูลค่า (บาท)</th><th>สถานะ</th>' +
      "</tr></thead><tbody>" +
      skuHtml +
      "</tbody></table></div></td></tr>"
    );
  }

  function renderAdminDashboard(container) {
    const sum = FIFO.computeSummary(state.db.skus, state.db.lots, state.db.issues);

    const catRows = sum.categories
      .map(function (c) {
        const open = !!state.dashOpenCats[c.category];
        return (
          '<tr class="dash-cat" data-dash-cat="' +
          Utils.escapeHtml(c.category) +
          '" role="button" tabindex="0" aria-expanded="' +
          (open ? "true" : "false") +
          '">' +
          '<td><span class="dash-caret" aria-hidden="true">' +
          (open ? "▾" : "▸") +
          "</span> " +
          c.icon +
          " <strong>" +
          Utils.escapeHtml(c.short) +
          "</strong></td>" +
          '<td class="text-right">' +
          c.skuCount +
          "</td>" +
          '<td class="text-right">' +
          c.lotCount +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatInt(c.totalQty) +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatMoney(c.totalValue) +
          "</td>" +
          '<td class="text-right">' +
          c.webCount +
          " / " +
          c.camCount +
          "</td>" +
          '<td class="text-right">' +
          c.withPhoto +
          "/" +
          c.skuCount +
          "</td>" +
          '<td class="text-right">' +
          (c.lowCount > 0 ? '<span class="status-pill status-low">' + c.lowCount + "</span>" : "0") +
          "</td>" +
          "</tr>" +
          (open ? renderDashCategoryDetail(c.category) : "")
        );
      })
      .join("");

    const demoBanner =
      state.db.mode === "demo"
        ? '<div class="info-banner">ℹ️ <strong>กำลังใช้งานโหมดทดลอง (Local Demo)</strong> — ข้อมูลจริงครบทั้ง 82 SKU และ 114 ล็อตพร้อมใช้งานทันที หากต้องการออนไลน์ 100% ให้นำ URL จาก Google Apps Script มาใส่ใน <code>js/config.js</code> ช่อง <code>API_URL</code></div>'
        : '<div class="info-banner">🟢 <strong>เชื่อมต่อฐานข้อมูล Google Sheets & Google Drive ออนไลน์เรียบร้อยแล้ว</strong> (Backup อัตโนมัติทุกวันเวลา 17:30 น.)</div>';

    container.innerHTML =
      demoBanner +
      '<div class="admin-tab-toolbar">' +
      '<div class="admin-tab-toolbar-title">สรุปภาพรวมสต็อกและมูลค่าคงเหลือ</div>' +
      '<button type="button" id="btn-export-dashboard-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      '</div>' +
      '<div class="kpi-grid">' +
      '<div class="kpi-card"><div class="kpi-label">รายการหลัก (Master SKU)</div><div class="kpi-value">' +
      sum.totalSku +
      '</div><div class="kpi-sub">แยก ' +
      sum.totalLots +
      " ล็อต (FIFO)</div></div>" +
      '<div class="kpi-card kpi-teal"><div class="kpi-label">มูลค่าคงเหลือยกไป (บาท)</div><div class="kpi-value">' +
      Utils.formatMoney(sum.totalValue) +
      '</div><div class="kpi-sub">คงเหลือรวม ' +
      Utils.formatInt(sum.totalQty) +
      " หน่วย</div></div>" +
      '<div class="kpi-card kpi-warn"><div class="kpi-label">รายการรออนุมัติจ่าย</div><div class="kpi-value">' +
      sum.pendingCount +
      '</div><div class="kpi-sub">จ่ายแล้ว ' +
      sum.issuedCount +
      " | ยกเลิก " +
      sum.cancelledCount +
      "</div></div>" +
      '<div class="kpi-card kpi-danger"><div class="kpi-label">ยังไม่มีรูปภาพ / ใกล้หมด</div><div class="kpi-value">' +
      sum.missingPhoto +
      ' <span style="font-size:15px;color:#B45309;">/ ' +
      sum.lowCount +
      '</span></div><div class="kpi-sub">WEB ' +
      sum.webCount +
      " • ADMIN_CAM " +
      sum.camCount +
      "</div></div>" +
      "</div>" +
      '<div class="table-wrap">' +
      '<table class="data-table">' +
      "<thead><tr>" +
      "<th>หมวดหมู่วัสดุ</th>" +
      '<th class="text-right">SKU</th>' +
      '<th class="text-right">ล็อต</th>' +
      '<th class="text-right">คงเหลือ</th>' +
      '<th class="text-right">มูลค่า (บาท)</th>' +
      '<th class="text-right">WEB / CAM</th>' +
      '<th class="text-right">มีรูปแล้ว</th>' +
      '<th class="text-right">ใกล้หมด</th>' +
      "</tr></thead><tbody>" +
      catRows +
      "</tbody><tfoot><tr>" +
      "<td>รวมทั้งหมด</td>" +
      '<td class="text-right">' +
      sum.totalSku +
      "</td>" +
      '<td class="text-right">' +
      sum.totalLots +
      "</td>" +
      '<td class="text-right">' +
      Utils.formatInt(sum.totalQty) +
      "</td>" +
      '<td class="text-right">' +
      Utils.formatMoney(sum.totalValue) +
      "</td>" +
      '<td class="text-right">' +
      sum.webCount +
      " / " +
      sum.camCount +
      "</td>" +
      '<td class="text-right">' +
      (sum.totalSku - sum.missingPhoto) +
      "/" +
      sum.totalSku +
      "</td>" +
      '<td class="text-right">' +
      sum.lowCount +
      "</td>" +
      "</tr></tfoot></table></div>" +
      (state.db.mode === "demo"
        ? '<div class="mt-16 text-right"><button id="btn-reset-demo" class="btn btn-outline btn-sm">♻️ รีเซ็ตข้อมูลทดลองเป็นค่าเริ่มต้น</button></div>'
        : "");

    bindAdminDash(container);

    const expDashBtn = $("btn-export-dashboard-xlsx");
    if (expDashBtn) {
      expDashBtn.addEventListener("click", () => Utils.exportAdminDashboardExcel(state.db));
    }

    const resetBtn = $("btn-reset-demo");
    if (resetBtn) {
      resetBtn.addEventListener("click", async () => {
        if (!confirm("ต้องการรีเซ็ตข้อมูลโหมดทดลองกลับไปเป็นค่าเริ่มต้น 82 SKU / 114 ล็อตหรือไม่?")) return;
        Api.resetDemoData();
        Utils.toast("รีเซ็ตข้อมูลทดลองเรียบร้อยแล้ว", "success");
        await loadData(false);
      });
    }
  }

  function bindAdminDash(container) {
    container.querySelectorAll("[data-dash-cat]").forEach(function (row) {
      const toggle = function () {
        const id = row.getAttribute("data-dash-cat");
        if (!id) return;
        state.dashOpenCats[id] = !state.dashOpenCats[id];
        state.dashFocusCat = "";
        renderAdminDashboard(container);
      };
      row.addEventListener("click", toggle);
      row.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggle();
        }
      });
    });

    container.querySelectorAll("[data-dash-sku]").forEach(function (row) {
      const toggle = function () {
        const sku = row.getAttribute("data-dash-sku");
        if (!sku) return;
        state.dashOpenSkus[sku] = !state.dashOpenSkus[sku];
        state.dashFocusCat = "";
        renderAdminDashboard(container);
      };
      row.addEventListener("click", toggle);
      row.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggle();
        }
      });
    });

    container.querySelectorAll("[data-dash-search]").forEach(function (input) {
      input.addEventListener("click", function (ev) {
        ev.stopPropagation();
      });
      input.addEventListener("keydown", function (ev) {
        ev.stopPropagation();
      });
      input.addEventListener("input", function () {
        const id = input.getAttribute("data-dash-search");
        if (!id) return;
        state.dashQuery[id] = input.value;
        state.dashFocusCat = id;
        state.dashFocusPos = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
        renderAdminDashboard(container);
      });
    });

    container.querySelectorAll("[data-dash-low]").forEach(function (box) {
      box.addEventListener("click", function (ev) {
        ev.stopPropagation();
      });
      box.addEventListener("change", function () {
        const id = box.getAttribute("data-dash-low");
        if (!id) return;
        state.dashLowOnly[id] = !!box.checked;
        state.dashFocusCat = "";
        renderAdminDashboard(container);
      });
    });

    if (state.dashFocusCat) {
      const want = state.dashFocusCat;
      let target = null;
      container.querySelectorAll("[data-dash-search]").forEach(function (el) {
        if (el.getAttribute("data-dash-search") === want) target = el;
      });
      if (target) {
        target.focus();
        const pos = typeof state.dashFocusPos === "number" ? state.dashFocusPos : target.value.length;
        try {
          target.setSelectionRange(pos, pos);
        } catch (err) {
          /* บางเบราว์เซอร์ไม่ให้ตั้งตำแหน่งเคอร์เซอร์บนช่อง search */
        }
      }
    }
  }

  function renderAdminRequesters(container) {
    const q = String(state.reqQuery || "").trim().toLowerCase();
    const all = state.db.requesters || [];
    const nickMap = {};
    const fullMap = {};
    all.forEach(function (r) {
      const nick = String(r.nick || "").trim();
      const full = String(r.fullName || "").trim();
      if (nick) nickMap[nick] = (nickMap[nick] || 0) + 1;
      if (full) fullMap[full] = (fullMap[full] || 0) + 1;
    });
    const rows = all.filter(function (r) {
      if (!q) return true;
      return (String(r.nick || "") + " " + String(r.fullName || "") + " " + requesterLabel(r)).toLowerCase().indexOf(q) >= 0;
    });
    const editing = all.find(function (r) { return Number(r.row) === Number(state.reqEditRow); }) || null;
    const history = q
      ? (state.db.issues || []).filter(function (i) {
          return (issueRequesterText(i) + " " + String(i.Item_Name || "")).toLowerCase().indexOf(q) >= 0;
        })
      : [];

    const body = rows.length
      ? rows
          .map(function (r) {
            const dup = (nickMap[r.nick] || 0) > 1 || (r.fullName && (fullMap[r.fullName] || 0) > 1);
            const count = (state.db.issues || []).filter(function (i) {
              return issueRequesterText(i) === requesterLabel(r) || String(i.requesterNick || i.Requester_Nick || "") === r.nick;
            }).length;
            const active = String(r.status || "").toLowerCase() === "active";
            return (
              "<tr>" +
              "<td>" + Utils.escapeHtml(r.nick) + (dup ? ' <span class="status-pill status-low">ซ้ำ</span>' : "") + "</td>" +
              "<td>" + Utils.escapeHtml(r.fullName || "—") + "</td>" +
              "<td>" + Utils.escapeHtml(requesterLabel(r)) + "</td>" +
              "<td>" + (active ? '<span class="status-pill status-normal">Active</span>' : '<span class="status-pill status-cancel">Inactive</span>') + "</td>" +
              '<td class="text-right">' + count + "</td>" +
              "<td>" +
              '<button type="button" class="btn btn-outline btn-sm" data-req-edit="' + r.row + '">แก้ไข</button> ' +
              '<button type="button" class="btn btn-sm ' + (active ? "btn-danger-soft" : "btn-success") + '" data-req-toggle="' + r.row + '" data-req-next="' + (active ? "Inactive" : "Active") + '">' +
              (active ? "ปิดใช้งาน" : "เปิดใช้งาน") +
              "</button></td></tr>"
            );
          })
          .join("")
      : '<tr><td colspan="6" class="dash-empty">ไม่พบรายชื่อตามคำค้น</td></tr>';

    const histBody = history.length
      ? history
          .map(function (i) {
            return (
              "<tr><td>" + Utils.escapeHtml(i.Issue_ID) + "</td><td>" +
              Utils.escapeHtml(Utils.formatThaiDateShort(i.Timestamp)) + "</td><td>" +
              Utils.escapeHtml(issueRequesterText(i)) + "</td><td>" +
              Utils.escapeHtml(i.Item_Name) + "</td><td class=\"text-right\">" +
              Utils.formatInt(i.Qty_Issued) + "</td><td>" +
              Utils.escapeHtml(i.Status) + "</td></tr>"
            );
          })
          .join("")
      : "";

    container.innerHTML =
      '<div class="admin-tab-toolbar">' +
      '<div class="admin-tab-toolbar-title">จัดการรายชื่อผู้เบิก (' + rows.length + ' รายการ)</div>' +
      '<button type="button" id="btn-export-requesters-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      '</div>' +
      '<div class="card" style="margin-bottom:14px;">' +
      "<h3 style=\"margin:0 0 8px;color:#1F3A5F;\">" + (editing ? "แก้ไขรายชื่อผู้เบิก" : "เพิ่มรายชื่อผู้เบิก") + "</h3>" +
      '<p class="muted" style="margin:0 0 12px;font-size:13px;">ปิดสถานะได้โดยไม่ลบประวัติการเบิกเดิม รายการในช่องเบิกดึงจากชีต Master_Requesters</p>' +
      '<form id="form-requester" class="form-grid-2">' +
      '<input type="hidden" id="req-row" value="' + (editing ? editing.row : "") + '" />' +
      '<div class="form-group"><label class="form-label" for="req-nick">ชื่อเรียก</label>' +
      '<input id="req-nick" class="form-input" required value="' + Utils.escapeHtml(editing ? editing.nick : "") + '" /></div>' +
      '<div class="form-group"><label class="form-label" for="req-full">ชื่อ-นามสกุล</label>' +
      '<input id="req-full" class="form-input" value="' + Utils.escapeHtml(editing ? editing.fullName || "" : "") + '" placeholder="เว้นว่างได้ถ้าเป็นจุดใช้งาน" /></div>' +
      '<div class="form-group"><label class="form-label" for="req-status">สถานะ</label>' +
      '<select id="req-status" class="form-select">' +
      '<option value="Active"' + (!editing || String(editing.status).toLowerCase() === "active" ? " selected" : "") + ">Active</option>" +
      '<option value="Inactive"' + (editing && String(editing.status).toLowerCase() !== "active" ? " selected" : "") + ">Inactive</option>" +
      "</select></div>" +
      '<div class="form-group" style="display:flex;align-items:flex-end;gap:8px;">' +
      '<button type="submit" class="btn btn-teal">' + (editing ? "บันทึกการแก้ไข" : "เพิ่มรายชื่อ") + "</button>" +
      (editing ? '<button type="button" id="btn-req-cancel" class="btn btn-outline">ยกเลิกแก้ไข</button>' : "") +
      "</div></form></div>" +
      '<div class="form-group"><label class="form-label" for="req-search">ค้นหารายชื่อหรือประวัติ</label>' +
      '<input type="search" id="req-search" class="form-input" placeholder="ชื่อเรียก, ชื่อจริง หรือนามสกุล" value="' +
      Utils.escapeHtml(state.reqQuery || "") + '" /></div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      "<th>ชื่อเรียก</th><th>ชื่อ-นามสกุล</th><th>รายการที่แสดง</th><th>สถานะ</th><th class=\"text-right\">ประวัติเบิก</th><th></th>" +
      "</tr></thead><tbody>" + body + "</tbody></table></div>" +
      (q
        ? '<h3 style="margin:16px 0 8px;color:#1F3A5F;">ประวัติการเบิกที่ตรงกับคำค้น (' + history.length + ")</h3>" +
          (histBody
            ? '<div class="table-wrap"><table class="data-table navy-head"><thead><tr><th>ใบเบิก</th><th>วันที่</th><th>ผู้เบิก</th><th>วัสดุ</th><th class="text-right">จำนวน</th><th>สถานะ</th></tr></thead><tbody>' +
              histBody + "</tbody></table></div>"
            : '<div class="empty-state">ยังไม่มีประวัติการเบิกที่ตรงกับคำค้นนี้</div>')
        : "");

    const expReqBtn = $("btn-export-requesters-xlsx");
    if (expReqBtn) {
      expReqBtn.addEventListener("click", () => Utils.exportAdminRequestersExcel(rows, state.db.issues));
    }

    const search = $("req-search");
    if (search) {
      search.addEventListener("input", function () {
        state.reqQuery = search.value;
        const pos = search.selectionStart;
        renderAdminRequesters(container);
        const next = $("req-search");
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (err) {}
        }
      });
    }

    const form = $("form-requester");
    if (form) {
      form.addEventListener("submit", async function (ev) {
        ev.preventDefault();
        const nick = $("req-nick").value.trim();
        const fullName = $("req-full").value.trim();
        const status = $("req-status").value;
        const row = parseInt($("req-row").value, 10) || 0;
        if (!nick) {
          Utils.toast("กรุณาระบุชื่อเรียก", "warning");
          return;
        }
        try {
          await Api.saveRequester({ row: row, nick: nick, fullName: fullName, status: status }, state.adminPin);
          state.reqEditRow = 0;
          Utils.toast(row ? "แก้ไขรายชื่อแล้ว" : "เพิ่มรายชื่อแล้ว", "success");
          await loadData(false);
        } catch (err) {
          Utils.toast(err.message || String(err), "error", 4500);
        }
      });
    }

    const cancelBtn = $("btn-req-cancel");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", function () {
        state.reqEditRow = 0;
        renderAdminRequesters(container);
      });
    }

    container.querySelectorAll("[data-req-edit]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.reqEditRow = parseInt(btn.getAttribute("data-req-edit"), 10) || 0;
        renderAdminRequesters(container);
      });
    });

    container.querySelectorAll("[data-req-toggle]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const row = parseInt(btn.getAttribute("data-req-toggle"), 10) || 0;
        const next = btn.getAttribute("data-req-next");
        try {
          await Api.setRequesterStatus(row, next, state.adminPin);
          Utils.toast(next === "Active" ? "เปิดใช้งานรายชื่อแล้ว" : "ปิดใช้งานรายชื่อแล้ว ประวัติเดิมยังอยู่", "success");
          await loadData(false);
        } catch (err) {
          Utils.toast(err.message || String(err), "error", 4500);
        }
      });
    });
  }

  // ---------- TAB 2: Issue Approval & Soft Rollback ----------
  function renderAdminIssues(container) {
    const filters = ["รออนุมัติ", "จ่ายแล้ว", "ยกเลิก", "ทั้งหมด"];
    const personQ = String(state.issuePerson || "").trim().toLowerCase();
    const filtered = state.db.issues.filter(function (i) {
      const statusOk = state.issueFilter === "ทั้งหมด" ? true : i.Status === state.issueFilter;
      if (!statusOk) return false;
      if (!personQ) return true;
      const blob = (
        issueRequesterText(i) +
        " " +
        (i.requesterNick || i.Requester_Nick || "") +
        " " +
        (i.requesterFull || i.Requester_Full || "") +
        " " +
        (i.Requester || "")
      ).toLowerCase();
      return blob.indexOf(personQ) >= 0;
    });

    const approvableFiltered = filtered.filter(
      (r) => r.Status === "รออนุมัติ" && r.SKU && r.SKU !== "MANUAL"
    );
    const approvableIds = approvableFiltered.map((r) => r.Issue_ID);
    const selectedVisible = approvableIds.filter((id) => state.selectedApproveIds.has(id));
    const allSelected = approvableIds.length > 0 && selectedVisible.length === approvableIds.length;
    const totalSelected = state.selectedApproveIds.size;

    const cards =
      filtered.length === 0
        ? '<div class="empty-state">ไม่มีรายการเบิกในสถานะ "' + Utils.escapeHtml(state.issueFilter) + '"</div>'
        : filtered
            .map((r) => {
              const stCls =
                r.Status === "รออนุมัติ"
                  ? "st-pending"
                  : r.Status === "จ่ายแล้ว"
                  ? "st-done"
                  : "st-cancel";
              const pillCls =
                r.Status === "รออนุมัติ"
                  ? "status-pending"
                  : r.Status === "จ่ายแล้ว"
                  ? "status-done"
                  : "status-cancel";
              const canApprove = r.Status === "รออนุมัติ" && r.SKU && r.SKU !== "MANUAL";
              const canRollback = r.Status !== "ยกเลิก";
              const isChecked = canApprove && state.selectedApproveIds.has(r.Issue_ID);

              return (
                '<div class="issue-card ' +
                stCls +
                (isChecked ? " is-selected" : "") +
                '">' +
                '<div class="issue-top">' +
                '<div class="issue-check-wrap">' +
                (canApprove
                  ? '<input type="checkbox" class="batch-chk" data-approve-chk="' +
                    Utils.escapeHtml(r.Issue_ID) +
                    '" ' +
                    (isChecked ? "checked" : "") +
                    ' aria-label="เลือกรายการ ' +
                    Utils.escapeHtml(r.Issue_ID) +
                    '" />'
                  : "") +
                '<div><span class="issue-id">' +
                Utils.escapeHtml(r.Issue_ID) +
                '</span> <span class="sku-chip">' +
                Utils.escapeHtml(r.SKU) +
                '</span> <span class="sku-chip">' +
                Utils.escapeHtml(r.Lot_ID) +
                "</span></div></div>" +
                '<span class="status-pill ' +
                pillCls +
                '">' +
                Utils.escapeHtml(r.Status) +
                "</span></div>" +
                '<div class="issue-title">' +
                Utils.escapeHtml(r.Item_Name) +
                " — <strong>" +
                Utils.formatInt(r.Qty_Issued) +
                "</strong> หน่วย</div>" +
                '<div class="issue-meta">' +
                "👤 " +
                Utils.escapeHtml(issueRequesterText(r)) +
                " • 🏷️ " +
                Utils.escapeHtml(r.Method) +
                " • 🕒 " +
                Utils.escapeHtml(Utils.formatThaiDateShort(r.Timestamp)) +
                (r.Note ? "<br>📝 " + Utils.escapeHtml(r.Note) : "") +
                "</div>" +
                '<div class="issue-actions">' +
                (canApprove
                  ? '<button class="btn btn-success btn-sm" data-approve-id="' +
                    Utils.escapeHtml(r.Issue_ID) +
                    '">✅ อนุมัติจ่าย (FIFO)</button>'
                  : r.Status === "รออนุมัติ" && r.SKU === "MANUAL"
                  ? '<span class="status-pill status-low">⚠️ รายการ Manual ต้องระบุ SKU ในชีตก่อนตัด FIFO</span>'
                  : "") +
                (canRollback
                  ? '<button class="btn btn-danger-soft btn-sm" data-rollback-id="' +
                    Utils.escapeHtml(r.Issue_ID) +
                    '">↩️ ยกเลิก (Soft Rollback)</button>'
                  : "") +
                "</div></div>"
              );
            })
            .join("");

    const batchBar =
      approvableFiltered.length > 0
        ? '<div class="batch-bar">' +
          '<div class="batch-bar-left">' +
          '<label class="batch-select-all">' +
          '<input type="checkbox" id="chk-approve-all" class="batch-chk" ' +
          (allSelected ? "checked" : "") +
          " /> เลือกทั้งหมด (" +
          approvableFiltered.length +
          ")</label>" +
          (totalSelected > 0
            ? '<button type="button" id="btn-approve-clear" class="btn btn-outline btn-sm">ล้างที่เลือก</button>'
            : "") +
          "</div>" +
          '<button type="button" id="btn-approve-selected" class="btn btn-success btn-sm" ' +
          (totalSelected === 0 ? "disabled" : "") +
          ">✅ อนุมัติที่เลือก (" +
          totalSelected +
          " รายการ)</button>" +
          "</div>"
        : "";

    container.innerHTML =
      '<div class="admin-tab-toolbar">' +
      '<div class="admin-tab-toolbar-title">รายการเบิก-จ่าย (' + filtered.length + ' รายการ)</div>' +
      '<button type="button" id="btn-export-issues-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      '</div>' +
      '<div class="form-group"><label class="form-label" for="issue-person-search">ค้นหาผู้เบิกหรือจุดใช้งาน</label>' +
      '<input type="search" id="issue-person-search" class="form-input" placeholder="ชื่อเรียก, ชื่อจริง หรือนามสกุล" value="' +
      Utils.escapeHtml(state.issuePerson || "") +
      '" /></div>' +
      '<div class="filter-row">' +
      filters
        .map((f) => {
          const cnt = f === "ทั้งหมด" ? state.db.issues.length : state.db.issues.filter((i) => i.Status === f).length;
          return (
            '<button class="filter-chip ' +
            (state.issueFilter === f ? "active" : "") +
            '" data-issue-filter="' +
            f +
            '">' +
            f +
            " (" +
            cnt +
            ")</button>"
          );
        })
        .join("") +
      "</div>" +
      batchBar +
      '<div class="issue-list">' +
      cards +
      "</div>";

    const expIssuesBtn = $("btn-export-issues-xlsx");
    if (expIssuesBtn) {
      expIssuesBtn.addEventListener("click", () =>
        Utils.exportAdminIssuesExcel(filtered, state.issueFilter)
      );
    }

    const chkAll = $("chk-approve-all");
    if (chkAll) {
      chkAll.addEventListener("change", () => {
        if (chkAll.checked) {
          approvableIds.forEach((id) => state.selectedApproveIds.add(id));
        } else {
          approvableIds.forEach((id) => state.selectedApproveIds.delete(id));
        }
        renderAdminIssues(container);
      });
    }

    const clearSelBtn = $("btn-approve-clear");
    if (clearSelBtn) {
      clearSelBtn.addEventListener("click", () => {
        state.selectedApproveIds.clear();
        renderAdminIssues(container);
      });
    }

    const approveSelBtn = $("btn-approve-selected");
    if (approveSelBtn) {
      approveSelBtn.addEventListener("click", () => {
        const ids = Array.from(state.selectedApproveIds);
        if (ids.length === 0) return;
        openBatchFifoApproveModal(ids);
      });
    }

    container.querySelectorAll("[data-approve-chk]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const id = chk.getAttribute("data-approve-chk");
        if (chk.checked) state.selectedApproveIds.add(id);
        else state.selectedApproveIds.delete(id);
        renderAdminIssues(container);
      });
    });

    const personInput = $("issue-person-search");
    if (personInput) {
      personInput.addEventListener("input", function () {
        state.issuePerson = personInput.value;
        const pos = personInput.selectionStart;
        renderAdminIssues(container);
        const next = $("issue-person-search");
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (err) {}
        }
      });
    }

    container.querySelectorAll("[data-issue-filter]").forEach((b) => {
      b.addEventListener("click", () => {
        state.issueFilter = b.getAttribute("data-issue-filter");
        renderAdminIssues(container);
      });
    });

    container.querySelectorAll("[data-approve-id]").forEach((b) => {
      b.addEventListener("click", () => openFifoApproveModal(b.getAttribute("data-approve-id")));
    });

    container.querySelectorAll("[data-rollback-id]").forEach((b) => {
      b.addEventListener("click", () => handleRollbackClick(b.getAttribute("data-rollback-id")));
    });
  }

  function openFifoApproveModal(issueId) {
    openBatchFifoApproveModal([issueId]);
  }

  function openBatchFifoApproveModal(issueIds) {
    const selectedIssues = (issueIds || [])
      .map((id) => state.db.issues.find((i) => i.Issue_ID === id && i.Status === "รออนุมัติ" && i.SKU && i.SKU !== "MANUAL"))
      .filter(Boolean)
      .sort((a, b) => {
        const t = String(a.Timestamp || "").localeCompare(String(b.Timestamp || ""));
        if (t !== 0) return t;
        return String(a.Issue_ID || "").localeCompare(String(b.Issue_ID || ""), "en", { numeric: true });
      });

    if (selectedIssues.length === 0) {
      Utils.toast("ไม่มีรายการที่สามารถอนุมัติได้", "warning");
      return;
    }

    // จำลองล็อต FIFO แบบสะสม เพื่อให้ถ้าติ๊กเบิก SKU เดียวกันหลายใบ จะคำนวณยอดต่อกันถูกต้อง
    const virtualLots = state.db.lots.map((l) => Object.assign({}, l));
    const plans = selectedIssues.map((issue) => {
      const plan = FIFO.planAllocation(virtualLots, issue.SKU, issue.Qty_Issued);
      if (plan.ok) {
        plan.allocations.forEach((a) => {
          const lotRef = virtualLots.find((vl) => vl.Lot_ID === a.Lot_ID);
          if (lotRef) lotRef.Balance_Qty = Math.max(0, (Number(lotRef.Balance_Qty) || 0) - a.Qty);
        });
      }
      return { issue: issue, plan: plan };
    });

    const okQueue = plans.filter((p) => p.plan.ok).map((p) => p.issue.Issue_ID);
    const shortCount = plans.length - okQueue.length;
    state.pendingApproveIssueId = okQueue[0] || null;
    state.pendingApproveQueue = okQueue;

    const body = $("fifo-preview-body");
    const confirmBtn = $("btn-confirm-fifo");
    $("fifo-admin-note").value = "";

    let html = "";
    if (plans.length === 1) {
      const item = plans[0];
      const issue = item.issue;
      const plan = item.plan;
      html =
        "<div><strong>ใบเบิก:</strong> " +
        Utils.escapeHtml(issue.Issue_ID) +
        " • <strong>ผู้เบิก:</strong> " +
        Utils.escapeHtml(issueRequesterText(issue)) +
        "</div>" +
        "<div><strong>รายการ:</strong> " +
        Utils.escapeHtml(issue.Item_Name) +
        " (" +
        Utils.escapeHtml(issue.SKU) +
        ") จำนวน <strong>" +
        Utils.formatInt(issue.Qty_Issued) +
        "</strong></div>";

      if (!plan.ok) {
        html +=
          '<div class="warn-box mt-12">❌ <strong>สต็อกคงเหลือไม่เพียงพอ!</strong><br>คงเหลือรวมที่ตัดได้: ' +
          Utils.formatInt(plan.totalAvailable) +
          " หน่วย (ขาดอีก " +
          Utils.formatInt(plan.shortage) +
          " หน่วย) — กรุณารับของเข้าคลัง (PO) หรือแก้ไขจำนวน</div>";
      } else {
        html +=
          '<div class="mt-12" style="font-weight:700;color:#1F3A5F;">แผนการตัดล็อตอัตโนมัติ (FIFO — ล็อตเก่าออกก่อน):' +
          (plan.allocations.length > 1
            ? ' <span class="status-pill status-low">แตก ' + plan.allocations.length + " แถวข้ามล็อต</span>"
            : "") +
          "</div>" +
          '<ul class="fifo-alloc-list">' +
          plan.allocations
            .map(
              (a) =>
                '<li class="fifo-alloc-item"><div><strong>' +
                Utils.escapeHtml(a.Lot_ID) +
                "</strong> (" +
                Utils.escapeHtml(a.Lot_Tag) +
                ')<div style="font-size:12px;color:#475569;">คงเหลือ ' +
                a.Remaining_Before +
                " → " +
                a.Remaining_After +
                " • @" +
                Utils.formatMoney(a.Unit_Price) +
                ' บาท</div></div><div style="font-size:17px;font-weight:800;color:#1F3A5F;">-' +
                a.Qty +
                "</div></li>"
            )
            .join("") +
          "</ul>";
      }
      confirmBtn.disabled = !plan.ok;
      confirmBtn.textContent = "✅ ยืนยันตัดสต็อก";
    } else {
      html =
        '<div style="margin-bottom:10px;">เลือกทั้งหมด <strong>' +
        plans.length +
        " รายการ</strong> • ตัดได้ทันที <strong style=\"color:#15803D;\">" +
        okQueue.length +
        " รายการ</strong>" +
        (shortCount > 0
          ? ' • สต็อกไม่พอ <strong style="color:#B91C1C;">' + shortCount + " รายการ</strong> (จะข้ามให้)"
          : "") +
        "</div>" +
        '<div class="batch-preview-list">' +
        plans
          .map((item) => {
            const issue = item.issue;
            const plan = item.plan;
            const allocSummary = plan.ok
              ? plan.allocations
                  .map(
                    (a) =>
                      Utils.escapeHtml(a.Lot_ID) +
                      " (-" +
                      a.Qty +
                      " @" +
                      Utils.formatMoney(a.Unit_Price) +
                      ")"
                  )
                  .join(" + ")
              : "❌ คงเหลือตัดได้ " +
                Utils.formatInt(plan.totalAvailable) +
                " (ขาด " +
                Utils.formatInt(plan.shortage) +
                ")";
            return (
              '<div class="batch-preview-card ' +
              (plan.ok ? "" : "is-short") +
              '">' +
              '<div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;">' +
              "<strong>" +
              Utils.escapeHtml(issue.Issue_ID) +
              " • " +
              Utils.escapeHtml(issue.SKU) +
              "</strong>" +
              '<span class="status-pill ' +
              (plan.ok ? "status-normal" : "status-out") +
              '">' +
              (plan.ok ? "พร้อมจ่าย -" + Utils.formatInt(issue.Qty_Issued) : "สต็อกไม่พอ") +
              "</span></div>" +
              '<div style="font-size:13px;margin:2px 0;">' +
              Utils.escapeHtml(issue.Item_Name) +
              " • 👤 " +
              Utils.escapeHtml(issueRequesterText(issue)) +
              "</div>" +
              '<div style="font-size:12px;color:#475569;">' +
              allocSummary +
              "</div></div>"
            );
          })
          .join("") +
        "</div>";

      confirmBtn.disabled = okQueue.length === 0;
      confirmBtn.textContent =
        shortCount > 0
          ? "✅ อนุมัติเฉพาะที่พอ (" + okQueue.length + "/" + plans.length + ")"
          : "✅ ยืนยันตัดสต็อกทั้งหมด (" + okQueue.length + " รายการ)";
    }

    body.innerHTML = html;
    $("modal-fifo-approve").classList.remove("hidden");
  }

  async function handleConfirmFifoApprove() {
    const queue = (state.pendingApproveQueue && state.pendingApproveQueue.length > 0)
      ? state.pendingApproveQueue.slice()
      : (state.pendingApproveIssueId ? [state.pendingApproveIssueId] : []);
    if (queue.length === 0) return;

    const btn = $("btn-confirm-fifo");
    const adminNote = $("fifo-admin-note").value.trim();
    btn.disabled = true;

    let okCount = 0;
    let splitCount = 0;
    const failed = [];

    try {
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i];
        btn.textContent =
          queue.length > 1
            ? "กำลังอนุมัติ " + (i + 1) + "/" + queue.length + "..."
            : "กำลังตัดสต็อก FIFO...";
        try {
          const res = await Api.approveIssue(id, state.adminPin, adminNote);
          okCount += 1;
          state.selectedApproveIds.delete(id);
          if (res.allocations && res.allocations.length > 1) splitCount += 1;
        } catch (err) {
          failed.push(id + ": " + (err.message || err));
        }
      }

      closeModal("modal-fifo-approve");
      state.pendingApproveQueue = [];
      state.pendingApproveIssueId = null;

      if (failed.length === 0) {
        const splitInfo = splitCount > 0 ? " (แตกข้ามล็อต " + splitCount + " รายการ)" : "";
        Utils.toast(
          queue.length > 1
            ? "อนุมัติจ่ายสำเร็จครบทั้ง " + okCount + " รายการ" + splitInfo
            : "อนุมัติจ่ายและตัดสต็อก FIFO สำเร็จ" + splitInfo,
          "success",
          4000
        );
      } else if (okCount > 0) {
        Utils.toast(
          "อนุมัติสำเร็จ " + okCount + " รายการ / ไม่สำเร็จ " + failed.length + " รายการ (" + failed.join("; ") + ")",
          "warning",
          6000
        );
      } else {
        Utils.toast("อนุมัติไม่สำเร็จ: " + failed.join("; "), "error", 5500);
      }
      await loadData(false);
    } finally {
      btn.disabled = false;
      btn.textContent = "✅ ยืนยันตัดสต็อก";
    }
  }

  async function handleRollbackClick(issueId) {
    const reason = prompt(
      "ยืนยันยกเลิกรายการ " +
        issueId +
        " (Soft Rollback — ระบบจะเปลี่ยนสถานะเป็น 'ยกเลิก' และไม่ลบแถวทิ้ง)\nกรุณาระบุเหตุผล:",
      "เบิกผิดพลาด / ยกเลิกการเบิก"
    );
    if (reason === null) return;
    try {
      await Api.rollbackIssue(issueId, state.adminPin, reason.trim());
      Utils.toast("ยกเลิกรายการ " + issueId + " และคืนยอดสต็อกเรียบร้อยแล้ว", "success");
      await loadData(false);
    } catch (err) {
      Utils.toast("ยกเลิกไม่สำเร็จ: " + (err.message || err), "error");
    }
  }

  // ---------- TAB 3: Photo Studio (WEB 15 / ADMIN_CAM 67 / Compress <= 1000px) ----------
  function renderAdminPhotos(container) {
    const allSkus = state.db.skus;
    const missingCnt = allSkus.filter((s) => !String(s.Image_URL || "").trim()).length;
    const webCnt = allSkus.filter((s) => s.Image_Source === "WEB").length;
    const camCnt = allSkus.filter((s) => s.Image_Source === "ADMIN_CAM").length;
    const hasCnt = allSkus.length - missingCnt;

    const chips = [
      { id: "MISSING", label: "ยังไม่มีรูป (" + missingCnt + ")" },
      { id: "WEB", label: "WEB (" + webCnt + ")" },
      { id: "ADMIN_CAM", label: "ADMIN_CAM (" + camCnt + ")" },
      { id: "HAS", label: "มีรูปแล้ว (" + hasCnt + ")" },
      { id: "ALL", label: "ทั้งหมด (" + allSkus.length + ")" }
    ];

    const q = state.photoSearch.trim().toLowerCase();
    const list = allSkus.filter((s) => {
      const hasPhoto = Boolean(String(s.Image_URL || "").trim());
      if (state.photoFilter === "MISSING" && hasPhoto) return false;
      if (state.photoFilter === "HAS" && !hasPhoto) return false;
      if (state.photoFilter === "WEB" && s.Image_Source !== "WEB") return false;
      if (state.photoFilter === "ADMIN_CAM" && s.Image_Source !== "ADMIN_CAM") return false;
      if (q && !(s.SKU + " " + s.Item_Name).toLowerCase().includes(q)) return false;
      return true;
    });

    const cards =
      list.length === 0
        ? '<div class="empty-state" style="grid-column:1/-1;">🎉 ครบแล้ว! ไม่มีรายการในตัวกรองนี้</div>'
        : list
            .map((s) => {
              const imgUrl = Utils.normalizeImageUrl(s.Image_URL);
              const catMeta = Utils.getCategoryMeta(s.Category);
              const srcCls = s.Image_Source === "WEB" ? "source-web" : "source-cam";
              return (
                '<div class="photo-card">' +
                '<div class="photo-card-img">' +
                (imgUrl
                  ? '<img src="' + Utils.escapeHtml(imgUrl) + '" alt="' + Utils.escapeHtml(s.Item_Name) + '" loading="lazy" />'
                  : catMeta.icon) +
                '<span class="source-chip photo-badge-src ' +
                srcCls +
                '">' +
                Utils.escapeHtml(s.Image_Source) +
                "</span></div>" +
                '<div class="photo-card-body">' +
                '<div class="sku-chip" style="align-self:flex-start;">' +
                Utils.escapeHtml(s.SKU) +
                (s.Barcode_Box ? " • ▐▌" : "") +
                "</div>" +
                '<div class="photo-card-name">' +
                Utils.escapeHtml(s.Item_Name) +
                "</div>" +
                '<div class="photo-card-actions">' +
                '<button class="btn btn-teal btn-sm" data-upload-sku="' +
                Utils.escapeHtml(s.SKU) +
                '">📷 ถ่าย/แอดรูป</button>' +
                '<button class="btn btn-outline btn-sm" style="flex:0 0 auto;" data-edit-sku="' +
                Utils.escapeHtml(s.SKU) +
                '" title="แก้ไขบาร์โค้ด/ลิงก์รูป">✏️</button>' +
                "</div></div></div>"
              );
            })
            .join("");

    container.innerHTML =
      '<div class="admin-tab-toolbar">' +
      '<div class="admin-tab-toolbar-title">จัดการรูปภาพวัสดุ (' + list.length + ' รายการ)</div>' +
      '<button type="button" id="btn-export-photos-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      '</div>' +
      '<div class="info-banner">📸 เมื่อกด <strong>ถ่าย/แอดรูป</strong> ระบบจะบีบอัดรูปอัตโนมัติ (กว้างไม่เกิน <strong>1000px</strong>) ก่อนส่งไปเก็บใน Google Drive และอัปเดต <code>Image_URL</code> ใน <code>Master_SKU</code> ทันที</div>' +
      '<div class="search-box" style="margin-bottom:10px;"><span class="search-icon">🔍</span>' +
      '<input type="search" id="photo-search" class="search-input" value="' +
      Utils.escapeHtml(state.photoSearch) +
      '" placeholder="ค้นหา SKU หรือชื่อวัสดุ..." /></div>' +
      '<div class="filter-row">' +
      chips
        .map(
          (c) =>
            '<button class="filter-chip ' +
            (state.photoFilter === c.id ? "active" : "") +
            '" data-pfilter="' +
            c.id +
            '">' +
            c.label +
            "</button>"
        )
        .join("") +
      "</div>" +
      '<div class="photo-grid">' +
      cards +
      "</div>";

    const expPhotosBtn = $("btn-export-photos-xlsx");
    if (expPhotosBtn) {
      expPhotosBtn.addEventListener("click", () =>
        Utils.exportAdminPhotosExcel(list, state.photoFilter)
      );
    }

    $("photo-search").addEventListener("input", (e) => {
      state.photoSearch = e.target.value;
      renderAdminPhotos(container);
      const inp = $("photo-search");
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    });

    container.querySelectorAll("[data-pfilter]").forEach((b) => {
      b.addEventListener("click", () => {
        state.photoFilter = b.getAttribute("data-pfilter");
        renderAdminPhotos(container);
      });
    });

    container.querySelectorAll("[data-upload-sku]").forEach((b) => {
      b.addEventListener("click", () => {
        state.pendingPhotoSku = b.getAttribute("data-upload-sku");
        $("admin-photo-input").value = "";
        $("admin-photo-input").click();
      });
    });

    container.querySelectorAll("[data-edit-sku]").forEach((b) => {
      b.addEventListener("click", () => openSkuEditModal(b.getAttribute("data-edit-sku")));
    });
  }

  async function handlePhotoFileSelected(e) {
    const file = e.target.files && e.target.files[0];
    const sku = state.pendingPhotoSku;
    if (!file || !sku) return;

    try {
      Utils.toast("กำลังบีบอัดรูปภาพ...", "info", 2000);
      const compressed = await Utils.compressImageFile(file);
      Utils.toast(
        "บีบอัดแล้ว: " +
          compressed.originalKB +
          " KB → " +
          compressed.compressedKB +
          " KB (" +
          compressed.width +
          "x" +
          compressed.height +
          "px) กำลังอัปโหลด...",
        "info",
        3000
      );

      await Api.uploadImage(
        sku,
        compressed.base64,
        compressed.mimeType,
        sku + "_" + Date.now() + ".jpg",
        compressed.dataUrl,
        state.adminPin
      );
      Utils.toast("อัปโหลดรูปสำหรับ " + sku + " สำเร็จ!", "success");
      await loadData(false);
    } catch (err) {
      Utils.toast("อัปโหลดรูปไม่สำเร็จ: " + (err.message || err), "error", 4500);
    } finally {
      state.pendingPhotoSku = null;
    }
  }

  function openSkuEditModal(skuCode) {
    const s = state.db.skus.find((x) => x.SKU === skuCode);
    if (!s) return;
    $("sku-edit-title").textContent = "✏️ แก้ไข " + s.SKU + " — " + s.Item_Name;
    $("edit-sku-code").value = s.SKU;
    $("edit-barcode-box").value = s.Barcode_Box || "";
    $("edit-image-url").value = (s.Image_URL && !s.Image_URL.startsWith("data:")) ? s.Image_URL : "";
    $("edit-min-stock").value = s.Min_Stock;
    $("edit-note").value = s.Note || "";
    $("modal-sku-edit").classList.remove("hidden");
  }

  async function handleSaveSkuEdit(e) {
    e.preventDefault();
    const sku = $("edit-sku-code").value;
    const updates = {
      barcodeBox: $("edit-barcode-box").value.trim(),
      minStock: $("edit-min-stock").value,
      note: $("edit-note").value.trim()
    };
    const imgUrlVal = $("edit-image-url").value.trim();
    if (imgUrlVal) updates.imageUrl = imgUrlVal;

    try {
      await Api.updateSkuMeta(sku, updates, state.adminPin);
      closeModal("modal-sku-edit");
      Utils.toast("บันทึกข้อมูล " + sku + " เรียบร้อยแล้ว", "success");
      await loadData(false);
    } catch (err) {
      Utils.toast("บันทึกไม่สำเร็จ: " + (err.message || err), "error");
    }
  }

  // ---------- TAB 4: Receive PO ----------
  function renderAdminReceive(container) {
    const skuOpts = state.db.skus
      .map(
        (s) =>
          '<option value="' +
          Utils.escapeHtml(s.SKU) +
          '">' +
          Utils.escapeHtml(s.SKU + " — " + s.Item_Name + " (" + s.Unit + ")") +
          "</option>"
      )
      .join("");

    const recRows =
      state.db.receives.length === 0
        ? '<tr><td colspan="7" class="text-center muted">ยังไม่มีประวัติรับเข้า</td></tr>'
        : state.db.receives
            .slice(0, 30)
            .map(
              (r) =>
                "<tr>" +
                "<td><strong>" +
                Utils.escapeHtml(r.PO_No) +
                "</strong></td>" +
                "<td>" +
                Utils.escapeHtml(r.Date) +
                "</td>" +
                '<td><span class="sku-chip">' +
                Utils.escapeHtml(r.Lot_ID) +
                "</span></td>" +
                "<td>" +
                Utils.escapeHtml(r.SKU) +
                " — " +
                Utils.escapeHtml(r.Item_Name) +
                "</td>" +
                '<td class="text-right">' +
                Utils.formatInt(r.Qty_In) +
                "</td>" +
                '<td class="text-right">' +
                Utils.formatMoney(r.Unit_Price) +
                "</td>" +
                '<td class="text-right">' +
                Utils.formatMoney(r.Total_Price) +
                "</td></tr>"
            )
            .join("");

    container.innerHTML =
      '<div class="admin-tab-toolbar">' +
      '<div class="admin-tab-toolbar-title">ประวัติรับเข้าคลัง / PO (' + state.db.receives.length + ' รายการ)</div>' +
      '<button type="button" id="btn-export-receives-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      '</div>' +
      '<div class="card" style="margin-bottom:14px;">' +
      '<h3 style="margin:0 0 12px;color:#1F3A5F;">📥 บันทึกรับวัสดุเข้าคลัง (สร้างล็อต FIFO ใหม่)</h3>' +
      '<form id="form-receive-po">' +
      '<div class="form-grid-2">' +
      '<div class="form-group"><label class="form-label">เลขที่ใบตรวจรับ / PO *</label><input type="text" id="rec-po" class="form-input" placeholder="เช่น PO-2570-015" required /></div>' +
      '<div class="form-group"><label class="form-label">วันที่รับเข้า *</label><input type="date" id="rec-date" class="form-input" value="' +
      Utils.todayISO() +
      '" required /></div>' +
      '<div class="form-group"><label class="form-label">รายการวัสดุ (SKU) *</label><select id="rec-sku" class="form-select" required>' +
      skuOpts +
      "</select></div>" +
      '<div class="form-group"><label class="form-label">แท็กล็อต/ไตรมาส *</label><input type="text" id="rec-tag" class="form-input" value="Q1-70" placeholder="เช่น Q1-69, Q2-69" required /></div>' +
      '<div class="form-group"><label class="form-label">จำนวนที่รับเข้า *</label><input type="number" id="rec-qty" class="form-input" min="1" value="10" required /></div>' +
      '<div class="form-group"><label class="form-label">ราคาต่อหน่วย (บาท) *</label><input type="number" id="rec-price" class="form-input" min="0" step="0.01" placeholder="0.00" required /></div>' +
      "</div>" +
      '<button type="submit" class="btn btn-primary btn-lg btn-block">➕ บันทึกรับเข้าคลัง</button>' +
      "</form></div>" +
      '<div class="table-wrap"><table class="data-table navy-head"><thead><tr>' +
      "<th>เลขที่ PO</th><th>วันที่</th><th>Lot_ID</th><th>รายการ</th>" +
      '<th class="text-right">จำนวนรับ</th><th class="text-right">ราคา/หน่วย</th><th class="text-right">ราคารวม</th>' +
      "</tr></thead><tbody>" +
      recRows +
      "</tbody></table></div>";

    const expRecBtn = $("btn-export-receives-xlsx");
    if (expRecBtn) {
      expRecBtn.addEventListener("click", () => Utils.exportAdminReceivesExcel(state.db.receives));
    }

    $("form-receive-po").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await Api.receiveStock(
          {
            poNo: $("rec-po").value.trim(),
            date: $("rec-date").value,
            sku: $("rec-sku").value,
            lotTag: $("rec-tag").value.trim(),
            qty: Number($("rec-qty").value),
            unitPrice: Number($("rec-price").value)
          },
          state.adminPin
        );
        Utils.toast("รับเข้าสำเร็จ! สร้างล็อตใหม่ " + (res.lotId || ""), "success", 3800);
        await loadData(false);
      } catch (err) {
        Utils.toast("รับเข้าไม่สำเร็จ: " + (err.message || err), "error");
      }
    });
  }

  // ---------- TAB 5: QR Code Labels Generator (A4 Print) ----------
  function renderAdminLabels(container) {
    const cats = (global.APP_CONFIG && global.APP_CONFIG.CATEGORIES) || [];
    const visibleSkus = state.db.skus.filter(
      (s) => state.labelCat === "ALL" || s.Category === state.labelCat
    );

    if (state.selectedLabelSkus.size === 0 && visibleSkus.length > 0) {
      // เลือก 8 รายการแรกเป็นตัวอย่างเริ่มต้น
      visibleSkus.slice(0, 8).forEach((s) => state.selectedLabelSkus.add(s.SKU));
    }

    const previewSkus = state.db.skus.filter((s) => state.selectedLabelSkus.has(s.SKU));

    container.innerHTML =
      '<div class="info-banner">🖨️ เลือกรายการที่ต้องการพิมพ์ป้ายติดหน้าตู้ — QR Code จะฝังลิงก์ <code>' +
      Utils.escapeHtml(Utils.getBaseWebUrl()) +
      '?sku=รหัสวัสดุ</code> เพื่อให้สแกนด้วยกล้องมือถือทั่วไปได้ทันที!</div>' +
      '<div class="card" style="margin-bottom:14px;">' +
      '<div class="filter-row">' +
      '<select id="label-cat-select" class="form-select" style="width:auto;height:40px;font-size:13.5px;">' +
      '<option value="ALL">ทุกหมวดหมู่ (82 รายการ)</option>' +
      cats
        .map(
          (c) =>
            '<option value="' +
            Utils.escapeHtml(c.id) +
            '" ' +
            (state.labelCat === c.id ? "selected" : "") +
            ">" +
            Utils.escapeHtml(c.label) +
            "</option>"
        )
        .join("") +
      "</select>" +
      '<select id="label-cols-select" class="form-select" style="width:auto;height:40px;font-size:13.5px;">' +
      '<option value="2" ' +
      (state.labelCols === 2 ? "selected" : "") +
      ">2 คอลัมน์ (ป้ายใหญ่ ~8 ป้าย/A4)</option>" +
      '<option value="3" ' +
      (state.labelCols === 3 ? "selected" : "") +
      ">3 คอลัมน์ (ประหยัดกระดาษ ~12 ป้าย/A4)</option>" +
      "</select>" +
      '<button id="btn-label-select-all" class="btn btn-outline btn-sm">เลือกทั้งหมดในหมวด</button>' +
      '<button id="btn-label-clear" class="btn btn-outline btn-sm">ล้างที่เลือก</button>' +
      '<button id="btn-print-labels" class="btn btn-primary btn-sm">🖨️ สั่งพิมพ์ป้าย A4 (' +
      previewSkus.length +
      ")</button>" +
      '<button type="button" id="btn-export-labels-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      "</div>" +
      '<div style="max-height:170px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px;display:flex;flex-wrap:wrap;gap:6px;">' +
      visibleSkus
        .map((s) => {
          const checked = state.selectedLabelSkus.has(s.SKU);
          return (
            '<label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;background:' +
            (checked ? "#E6F4F4" : "#F8FAFC") +
            ';border:1px solid #CBD5E1;padding:4px 8px;border-radius:8px;cursor:pointer;">' +
            '<input type="checkbox" data-lbl-chk="' +
            Utils.escapeHtml(s.SKU) +
            '" ' +
            (checked ? "checked" : "") +
            " />" +
            "<strong>" +
            Utils.escapeHtml(s.SKU) +
            "</strong> " +
            Utils.escapeHtml(s.Item_Name) +
            "</label>"
          );
        })
        .join("") +
      "</div></div>" +
      '<div class="section-mini-title">ตัวอย่างป้ายที่จะพิมพ์ (' +
      previewSkus.length +
      " ป้าย)</div>" +
      '<div id="label-preview-grid" class="label-preview-grid">' +
      (previewSkus.length === 0
        ? '<div class="empty-state" style="grid-column:1/-1;">กรุณาติ๊กเลือกอย่างน้อย 1 รายการ</div>'
        : previewSkus
            .slice(0, 16)
            .map((s) => {
              const imgUrl = Utils.normalizeImageUrl(s.Image_URL);
              const catMeta = Utils.getCategoryMeta(s.Category);
              return (
                '<div class="qr-label-card">' +
                '<div class="qr-label-head">งานการเงิน กองคลัง (ม.ร.)</div>' +
                '<div class="qr-label-visuals">' +
                '<div class="qr-label-photo">' +
                (imgUrl ? '<img src="' + Utils.escapeHtml(imgUrl) + '" />' : catMeta.icon) +
                "</div>" +
                '<div class="qr-label-qr" data-qr-sku="' +
                Utils.escapeHtml(s.SKU) +
                '"></div></div>' +
                '<div class="qr-label-sku">' +
                Utils.escapeHtml(s.SKU) +
                "</div>" +
                '<div class="qr-label-name">' +
                Utils.escapeHtml(s.Item_Name) +
                "</div></div>"
              );
            })
            .join("")) +
      "</div>";

    // Render QR previews
    if (typeof global.QRCode !== "undefined") {
      container.querySelectorAll("[data-qr-sku]").forEach((el) => {
        const sku = el.getAttribute("data-qr-sku");
        new global.QRCode(el, {
          text: Utils.buildQrTargetUrl(sku),
          width: 112,
          height: 112,
          correctLevel: global.QRCode.CorrectLevel.M
        });
      });
    }

    $("label-cat-select").addEventListener("change", (e) => {
      state.labelCat = e.target.value;
      renderAdminLabels(container);
    });
    $("label-cols-select").addEventListener("change", (e) => {
      state.labelCols = parseInt(e.target.value, 10) || 2;
    });
    $("btn-label-select-all").addEventListener("click", () => {
      visibleSkus.forEach((s) => state.selectedLabelSkus.add(s.SKU));
      renderAdminLabels(container);
    });
    $("btn-label-clear").addEventListener("click", () => {
      state.selectedLabelSkus.clear();
      renderAdminLabels(container);
    });
    container.querySelectorAll("[data-lbl-chk]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const sku = chk.getAttribute("data-lbl-chk");
        if (chk.checked) state.selectedLabelSkus.add(sku);
        else state.selectedLabelSkus.delete(sku);
        renderAdminLabels(container);
      });
    });
    $("btn-print-labels").addEventListener("click", () => {
      if (previewSkus.length === 0) {
        Utils.toast("กรุณาเลือกอย่างน้อย 1 รายการก่อนสั่งพิมพ์", "warning");
        return;
      }
      printQrLabels(previewSkus);
    });
    const expLabelsBtn = $("btn-export-labels-xlsx");
    if (expLabelsBtn) {
      expLabelsBtn.addEventListener("click", () => {
        const exportList = previewSkus.length > 0 ? previewSkus : visibleSkus;
        const lbl = previewSkus.length > 0 ? "ที่เลือก" : state.labelCat;
        Utils.exportAdminLabelsExcel(exportList, lbl);
      });
    }
  }

  function printQrLabels(skuList) {
    setPageOrientation("portrait", "6mm");
    const area = $("print-area");
    area.innerHTML =
      '<div class="print-labels-grid ' +
      (state.labelCols === 3 ? "cols-3" : "") +
      '">' +
      skuList
        .map((s) => {
          const imgUrl = Utils.normalizeImageUrl(s.Image_URL);
          const catMeta = Utils.getCategoryMeta(s.Category);
          return (
            '<div class="print-label-item">' +
            '<div class="print-label-org">งานการเงิน กองคลัง (ม.ร.) • สแกนเพื่อเบิก</div>' +
            '<div class="print-label-media">' +
            '<div class="print-label-photo">' +
            (imgUrl ? '<img src="' + Utils.escapeHtml(imgUrl) + '" />' : catMeta.icon) +
            "</div>" +
            '<div class="print-label-qr" data-print-qr="' +
            Utils.escapeHtml(s.SKU) +
            '"></div></div>' +
            '<div class="print-label-sku">' +
            Utils.escapeHtml(s.SKU) +
            "</div>" +
            '<div class="print-label-name">' +
            Utils.escapeHtml(s.Item_Name) +
            "</div>" +
            '<div class="print-label-unit">หน่วยนับ: ' +
            Utils.escapeHtml(s.Unit) +
            "</div></div>"
          );
        })
        .join("") +
      "</div>";

    if (typeof global.QRCode !== "undefined") {
      area.querySelectorAll("[data-print-qr]").forEach((el) => {
        new global.QRCode(el, {
          text: Utils.buildQrTargetUrl(el.getAttribute("data-print-qr")),
          width: 140,
          height: 140,
          correctLevel: global.QRCode.CorrectLevel.M
        });
      });
    }

    setTimeout(() => window.print(), 350);
  }

  // ---------- TAB 6: Official Reports & Excel Export (NO IMAGES IN TABLES) ----------
  function renderAdminReports(container) {
    let sumBal = 0;
    let sumVal = 0;
    const rows = state.db.lots
      .map((l, idx) => {
        sumBal += Number(l.Balance_Qty) || 0;
        sumVal += Number(l.Balance_Value) || 0;
        return (
          "<tr>" +
          '<td class="text-center">' +
          (idx + 1) +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(l.Lot_ID) +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(l.SKU) +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(l.Item_Name_Orig) +
          "</td>" +
          '<td class="text-center">' +
          Utils.escapeHtml(l.Unit) +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatInt(l.Balance_Qty) +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatMoney(l.Unit_Price) +
          "</td>" +
          '<td class="text-right">' +
          Utils.formatMoney(l.Balance_Value) +
          "</td></tr>"
        );
      })
      .join("");

    container.innerHTML =
      '<div class="card" style="margin-bottom:14px;">' +
      '<h3 style="margin:0 0 8px;color:#1F3A5F;">📑 รายงานราชการ (1.1) แบบทะเบียนวัสดุ &amp; Export Excel</h3>' +
      '<p class="muted" style="margin:0 0 12px;font-size:13.5px;">ตารางสะอาด <strong>ไม่มีรูปภาพปน</strong> สำหรับกระทบยอดเอกสารซื้อเข้า (PO) และเสนอผู้อำนวยการกองคลังลงนาม</p>' +
      '<div class="btn-row">' +
      '<button id="btn-export-xlsx" class="btn btn-success btn-lg">📊 Export Excel (.xlsx)</button>' +
      '<button id="btn-print-report" class="btn btn-primary btn-lg">🖨️ พิมพ์ A4 แนวนอน</button>' +
      "</div></div>" +
      '<div class="table-wrap">' +
      '<table class="data-table navy-head">' +
      "<thead><tr>" +
      '<th class="text-center">ลำดับ</th><th>Lot_ID</th><th>SKU</th><th>รายการวัสดุ (ตามล็อต)</th>' +
      '<th class="text-center">หน่วย</th><th class="text-right">คงเหลือตามระบบ</th>' +
      '<th class="text-right">ราคา/หน่วย</th><th class="text-right">มูลค่า (บาท)</th>' +
      "</tr></thead><tbody>" +
      rows +
      "</tbody><tfoot><tr>" +
      '<td colspan="5" class="text-right">รวมทั้งหมด (' +
      state.db.lots.length +
      " ล็อต)</td>" +
      '<td class="text-right">' +
      Utils.formatInt(sumBal) +
      "</td><td></td>" +
      '<td class="text-right">' +
      Utils.formatMoney(sumVal) +
      "</td></tr></tfoot></table></div>";

    $("btn-export-xlsx").addEventListener("click", () => Utils.exportToExcel(state.db));
    $("btn-print-report").addEventListener("click", () => printOfficialReport());
  }

  function printOfficialReport() {
    setPageOrientation("landscape", "8mm");
    let sumBal = 0;
    let sumVal = 0;
    const rows = state.db.lots
      .map((l, idx) => {
        sumBal += Number(l.Balance_Qty) || 0;
        sumVal += Number(l.Balance_Value) || 0;
        return (
          "<tr>" +
          '<td style="text-align:center;">' +
          (idx + 1) +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(l.Lot_ID) +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(l.SKU) +
          "</td>" +
          "<td>" +
          Utils.escapeHtml(l.Item_Name_Orig) +
          "</td>" +
          '<td style="text-align:center;">' +
          Utils.escapeHtml(l.Unit) +
          "</td>" +
          '<td style="text-align:right;">' +
          Utils.formatInt(l.Balance_Qty) +
          "</td>" +
          '<td style="text-align:right;">' +
          Utils.formatMoney(l.Unit_Price) +
          "</td>" +
          '<td style="text-align:right;">' +
          Utils.formatMoney(l.Balance_Value) +
          "</td>" +
          "<td></td><td></td><td></td></tr>"
        );
      })
      .join("");

    const fy = (global.APP_CONFIG && global.APP_CONFIG.FISCAL_YEAR) || "2570";
    $("print-area").innerHTML =
      '<div class="official-report">' +
      "<h1>ใบสรุปการรับ-จ่ายและกระทบยอดเอกสารซื้อเข้า — (1.1) แบบทะเบียนวัสดุ</h1>" +
      '<div class="report-sub">' +
      Utils.escapeHtml((global.APP_CONFIG && global.APP_CONFIG.ORG_FULL_NAME) || "") +
      " | ประจำปีงบประมาณ พ.ศ. " +
      fy +
      " | วันที่พิมพ์: " +
      Utils.formatThaiDateShort(Utils.nowTimestamp()) +
      "</div>" +
      '<table class="official-table">' +
      "<thead><tr>" +
      '<th style="width:36px;">ลำดับ</th>' +
      '<th style="width:78px;">Lot_ID</th>' +
      '<th style="width:58px;">SKU</th>' +
      "<th>รายการวัสดุ (ตามล็อต/ราคาจริง)</th>" +
      '<th style="width:48px;">หน่วย</th>' +
      '<th style="width:62px;">คงเหลือระบบ</th>' +
      '<th style="width:68px;">ราคา/หน่วย</th>' +
      '<th style="width:78px;">มูลค่า (บาท)</th>' +
      '<th style="width:52px;">นับจริง</th>' +
      '<th style="width:48px;">ผลต่าง</th>' +
      '<th style="width:90px;">หมายเหตุ/PO</th>' +
      "</tr></thead><tbody>" +
      rows +
      "</tbody><tfoot><tr>" +
      '<td colspan="5" style="text-align:right;">รวมทั้งหมด (' +
      state.db.lots.length +
      " ล็อต)</td>" +
      '<td style="text-align:right;">' +
      Utils.formatInt(sumBal) +
      "</td><td></td>" +
      '<td style="text-align:right;">' +
      Utils.formatMoney(sumVal) +
      "</td><td colspan='3'></td></tr></tfoot></table>" +
      '<div class="signature-row">' +
      '<div><div class="sig-line">ลงชื่อ................................................</div><div>(ผู้จัดทำ / ผู้ดูแลวัสดุ)</div><div>วันที่......../......../' +
      fy +
      "</div></div>" +
      '<div><div class="sig-line">ลงชื่อ................................................</div><div>(ผู้ตรวจสอบ / หัวหน้างานการเงิน)</div><div>วันที่......../......../' +
      fy +
      "</div></div>" +
      '<div><div class="sig-line">ลงชื่อ................................................</div><div>(ผู้เห็นชอบ / ผู้อำนวยการกองคลัง)</div><div>วันที่......../......../' +
      fy +
      "</div></div>" +
      "</div></div>";

    setTimeout(() => window.print(), 250);
  }

  function setPageOrientation(orientation, margin) {
    let styleEl = document.getElementById("dynamic-page-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "dynamic-page-style";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = "@media print { @page { size: A4 " + orientation + "; margin: " + margin + "; } }";
  }

  // ---------- TAB 7: Audit Log ----------
  function renderAdminAudit(container) {
    const rows =
      state.db.audits.length === 0
        ? '<tr><td colspan="6" class="text-center muted">ยังไม่มีประวัติ</td></tr>'
        : state.db.audits
            .slice(0, 120)
            .map(
              (a) =>
                "<tr>" +
                '<td style="white-space:nowrap;">' +
                Utils.escapeHtml(Utils.formatThaiDateShort(a.Timestamp)) +
                "</td>" +
                "<td><strong>" +
                Utils.escapeHtml(a.User_Action) +
                "</strong></td>" +
                "<td>" +
                Utils.escapeHtml(a.Target_Sheet) +
                "</td>" +
                '<td><span class="sku-chip">' +
                Utils.escapeHtml(a.Target_ID) +
                "</span></td>" +
                '<td style="max-width:200px;word-break:break-word;font-size:12px;">' +
                Utils.escapeHtml(a.Old_Value) +
                "</td>" +
                '<td style="max-width:240px;word-break:break-word;font-size:12px;">' +
                Utils.escapeHtml(a.New_Value) +
                "</td></tr>"
            )
            .join("");

    container.innerHTML =
      '<div class="admin-tab-toolbar">' +
      '<div class="admin-tab-toolbar-title">ประวัติการทำงานระบบ (' + state.db.audits.length + ' รายการ)</div>' +
      '<button type="button" id="btn-export-audit-xlsx" class="btn btn-success btn-sm">📊 Export Excel (.xlsx)</button>' +
      '</div>' +
      '<div class="info-banner">🛡️ <strong>Audit Log (Append-Only):</strong> ระบบบันทึกทุกการเปลี่ยนสถานะ การตัดสต็อก FIFO การรับเข้า และ Soft Rollback อัตโนมัติ (ห้ามลบแถวข้อมูล)</div>' +
      '<div class="table-wrap"><table class="data-table navy-head"><thead><tr>' +
      "<th>เวลา</th><th>การกระทำ</th><th>ชีต</th><th>รหัสเป้าหมาย</th><th>ค่าเดิม</th><th>ค่าใหม่</th>" +
      "</tr></thead><tbody>" +
      rows +
      "</tbody></table></div>";

    const expAuditBtn = $("btn-export-audit-xlsx");
    if (expAuditBtn) {
      expAuditBtn.addEventListener("click", () => Utils.exportAdminAuditExcel(state.db.audits));
    }
  }
})(window);
