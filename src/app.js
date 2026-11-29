import { JP80BlePrinter, buildPaymentCanvas, buildTestCanvas } from "./printer.js";
import { renderPhase2Page, handlePhase2Submit, handlePhase2Action } from "./phase2.js";
const app = document.getElementById("app");
const state = { user: null, settings: null, currentPayment: null, printer: null };
const pageMeta = {
  dashboard: ["ภาพรวมระบบ", "สรุปข้อมูลจากเอกสารที่บันทึกในฐานข้อมูลจริง"],
  new: ["จัดทำใบสั่งจ่าย", "บันทึกข้อมูลเพื่อออกเลขที่เอกสาร"],
  payments: ["ทะเบียนใบสั่งจ่าย", "ค้นหาและตรวจสอบเอกสารที่ออกในระบบ"],
  settings: ["ตั้งค่าระบบ", "ข้อมูลหน่วยงานและรูปแบบหัวเอกสาร"],
  printer: ["ศูนย์จัดการเครื่องพิมพ์", "ตรวจสอบช่องทางพิมพ์และทดสอบเครื่องพิมพ์"],
  approvals: ["ตรวจสอบและอนุมัติ", "คิวตรวจสอบเอกสารและอนุมัติการจ่ายเงิน"],
  cheques: ["ทะเบียนเช็ค", "บันทึกเลขที่เช็คและติดตามสถานะการเรียกเก็บ"],
  reports: ["รายงานการจ่ายเงิน", "สรุปและส่งออกรายการใบสั่งจ่าย"],
  users: ["จัดการผู้ใช้งาน", "สร้างบัญชีและกำหนดสิทธิ์ตามหน้าที่"],
};
const $ = (selector, root = document) => root.querySelector(selector);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function notify(title, text, icon = "info") {
  if (window.Swal) return Swal.fire({ title, text, icon, confirmButtonText: "ตกลง", confirmButtonColor: "#142a45" });
  window.alert(title + (text ? "\n" + text : ""));
  return Promise.resolve();
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.method && options.method.toUpperCase() !== "GET") {
    headers.set("X-TNBJO-Request", "1");
    if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  const type = response.headers.get("content-type") || "";
  const result = type.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(result?.error || "ไม่สามารถดำเนินการได้");
    error.status = response.status;
    throw error;
  }
  return result;
}

function bkkToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = {};
  for (const part of parts) if (part.type !== "literal") values[part.type] = part.value;
  return values.year + "-" + values.month + "-" + values.day;
}

function money(satang) {
  return new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(Number(satang || 0) / 100);
}

function dateThai(value) {
  if (!value) return "—";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "—";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(year, month - 1, day, 5)));
}

function methodLabel(value) {
  return ({ cheque: "เช็ค", transfer: "โอนเงิน", cash: "เงินสด" })[value] || "—";
}

function statusLabel(value) {
  return value === "cancelled"
    ? '<span class="status status-cancelled"><i class="fa-solid fa-ban"></i> ยกเลิก</span>'
    : '<span class="status status-issued"><i class="fa-solid fa-file-circle-check"></i> ออกเอกสารแล้ว</span>';
}
function approvalStatusText(value) {
  return ({pending_review:"รอตรวจสอบ",pending_approval:"รออนุมัติขั้นสุดท้าย",approved:"อนุมัติแล้ว",rejected:"ไม่อนุมัติ",not_required:"ไม่ต้องอนุมัติ"})[value] || "—";
}
function approvalBadge(value) {
  const cls = ({pending_review:"status-pending",pending_approval:"status-pending",approved:"status-issued",rejected:"status-cancelled",not_required:"status-muted"})[value] || "status-muted";
  return '<span class="status '+cls+'">'+esc(approvalStatusText(value))+'</span>';
}

function pageFromHash() {
  const route = (location.hash.replace(/^#\/?/, "") || "dashboard").split("?")[0];
  const parts = route.split("/");
  return { page: parts[0], id: parts[1] || null };
}

function pageLink(page, label, icon, active) {
  return '<a class="nav-link ' + (active === page ? "active" : "") + '" href="#/' + page + '">' +
    '<i class="fa-solid ' + icon + '"></i><span>' + label + '</span></a>';
}

function renderShell() {
  const current = pageFromHash().page;
  const role = state.user?.role || "viewer";
  const isAdmin = role === "admin";
  const canCreate = ["admin","finance"].includes(role);
  const canReview = ["admin","reviewer"].includes(role);
  window.tnbjoUser = state.user;
  const title = pageMeta[current]?.[0] || (current === "payment" ? "รายละเอียดใบสั่งจ่าย" : "TNBJO");
  const subtitle = pageMeta[current]?.[1] || "ระบบบริหารการจ่ายเงินและเอกสารการเงิน";
  const primaryLinks = [
    pageLink("dashboard","ภาพรวมระบบ","fa-chart-pie",current),
    ...(canCreate ? [pageLink("new","จัดทำใบสั่งจ่าย","fa-file-circle-plus",current)] : []),
    pageLink("payments","ทะเบียนใบสั่งจ่าย","fa-folder-open",current),
    ...(canReview ? [pageLink("approvals","ตรวจสอบและอนุมัติ","fa-stamp",current)] : []),
    pageLink("cheques","ทะเบียนเช็ค","fa-money-check","cheques"===current?current:current),
    pageLink("reports","รายงานการจ่ายเงิน","fa-chart-column",current),
    pageLink("printer","ศูนย์เครื่องพิมพ์","fa-print",current),
  ].join("");
  const adminLinks = isAdmin
    ? pageLink("users","จัดการผู้ใช้งาน","fa-users-gear",current) + pageLink("settings","ตั้งค่าระบบ","fa-gear",current)
    : "";
  const mobileLinks = [
    pageLink("dashboard","ภาพรวม","fa-chart-pie",current),
    pageLink("payments","เอกสาร","fa-folder-open",current),
    ...(canCreate ? [pageLink("new","สร้าง","fa-circle-plus",current)] : []),
    ...(canReview ? [pageLink("approvals","อนุมัติ","fa-stamp",current)] : []),
    pageLink("cheques","เช็ค","fa-money-check",current),
    pageLink("reports","รายงาน","fa-chart-column",current),
  ].slice(0,6).map(link=>link.replace('class="nav-link ','class="')).join("");
  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-mark"><i class="fa-solid fa-landmark"></i></div>
          <div><div class="brand-name">TNBJO</div><div class="brand-sub">FINANCIAL MANAGEMENT</div></div>
        </div>
        <div class="nav-group">
          <div class="nav-label">เมนูระบบงาน</div>
          ${primaryLinks}
        </div>
        <div class="nav-group">
          <div class="nav-label">กำหนดค่าระบบ</div>
          ${adminLinks}
        </div>
        <div class="sidebar-foot">Powered by TNBJO<br><span>${esc(state.user?.display_name)} · ${esc(roleNameThai(role))}</span></div>
      </aside>
      <div class="main-area">
        <header class="topbar">
          <div><div class="topbar-title">${esc(title)}</div><div class="topbar-subtitle">${esc(subtitle)}</div></div>
          <div class="user-menu">
            <div class="user-avatar"><i class="fa-solid fa-user-tie"></i></div>
            <div class="user-text"><strong>${esc(state.user?.display_name)}</strong><span>${esc(roleNameThai(role))}</span></div>
            <button class="icon-button" data-action="logout" title="ออกจากระบบ" aria-label="ออกจากระบบ"><i class="fa-solid fa-arrow-right-from-bracket"></i></button>
          </div>
        </header>
        <main id="page-content" class="page-wrap"><div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังโหลดข้อมูล</div></main>
      </div>
      <nav class="mobile-nav">
        ${mobileLinks}
      </nav>
    </div>`;
}
function roleNameThai(role) {
  return ({admin:"ผู้ดูแลระบบ",finance:"เจ้าหน้าที่การเงิน",reviewer:"ผู้ตรวจสอบ",viewer:"ผู้ดูรายงาน"})[role] || "ผู้ใช้งาน";
}

function pageHeading(title, description, action = "") {
  return '<div class="page-heading"><div><h1>' + title + '</h1><p>' + description + '</p></div>' + action + '</div>';
}

function emptyState(title, description, action = "") {
  return '<div class="empty-state"><i class="fa-regular fa-folder-open"></i><strong>' + title + '</strong><p>' + description + '</p>' + action + '</div>';
}

function paymentRows(payments) {
  if (!payments.length) return '<tr><td colspan="7">' + emptyState("ยังไม่มีเอกสาร", "เมื่อบันทึกใบสั่งจ่าย รายการจริงจะแสดงในทะเบียนนี้") + '</td></tr>';
  return payments.map((payment) => `
    <tr>
      <td><a class="doc-number" href="#/payment/${encodeURIComponent(payment.id)}">${esc(payment.document_no)}</a></td>
      <td>${esc(dateThai(payment.document_date))}</td>
      <td>${esc(payment.payee_name)}</td>
      <td>${esc(methodLabel(payment.payment_method))}</td>
      <td class="text-right">${money(payment.amount_satang)} บาท</td>
      <td>${statusLabel(payment.status)}</td>
      <td>${approvalBadge(payment.approval_status)}</td>
    </tr>`).join("");
}

async function renderDashboard() {
  const content = $("#page-content");
  content.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังอ่านข้อมูลจากฐานข้อมูล</div>';
  const data = await api("/api/dashboard");
  const s = data.summary || {};
  const quickCards = [
    ...(["admin","finance"].includes(state.user?.role) ? ['<a class="quick-card" href="#/new"><div class="quick-icon"><i class="fa-solid fa-file-circle-plus"></i></div><div><strong>จัดทำใบสั่งจ่าย</strong><span>บันทึกข้อมูลและส่งเข้ากระบวนการอนุมัติ</span></div></a>'] : []),
    '<a class="quick-card" href="#/payments"><div class="quick-icon"><i class="fa-solid fa-folder-open"></i></div><div><strong>ทะเบียนเอกสาร</strong><span>ค้นหาและเปิดดูเอกสารย้อนหลัง</span></div></a>',
    ...(["admin","reviewer"].includes(state.user?.role) ? ['<a class="quick-card" href="#/approvals"><div class="quick-icon"><i class="fa-solid fa-stamp"></i></div><div><strong>ตรวจสอบและอนุมัติ</strong><span>ดำเนินการตามลำดับผู้ตรวจสอบและผู้อนุมัติ</span></div></a>'] : []),
    '<a class="quick-card" href="#/cheques"><div class="quick-icon"><i class="fa-solid fa-money-check"></i></div><div><strong>ทะเบียนเช็ค</strong><span>บันทึกเลขที่เช็คและติดตามสถานะ</span></div></a>',
    '<a class="quick-card" href="#/reports"><div class="quick-icon"><i class="fa-solid fa-chart-column"></i></div><div><strong>รายงานการจ่ายเงิน</strong><span>กรองข้อมูลและส่งออก CSV</span></div></a>',
    '<a class="quick-card" href="#/printer"><div class="quick-icon"><i class="fa-solid fa-print"></i></div><div><strong>ศูนย์เครื่องพิมพ์</strong><span>ตรวจสอบและทดสอบหน้าพิมพ์</span></div></a>',
    ...(state.user?.role === "admin" ? ['<a class="quick-card" href="#/users"><div class="quick-icon"><i class="fa-solid fa-users-gear"></i></div><div><strong>จัดการผู้ใช้งาน</strong><span>สร้างบัญชีและกำหนดสิทธิ์</span></div></a>','<a class="quick-card" href="#/settings"><div class="quick-icon"><i class="fa-solid fa-gear"></i></div><div><strong>ตั้งค่าหน่วยงาน</strong><span>กำหนดหัวเอกสารและตราสัญลักษณ์</span></div></a>'] : [])
  ].join("");
  content.innerHTML = `
    ${pageHeading("ภาพรวมระบบ", "ข้อมูลสรุปจากเอกสารที่บันทึกไว้ในฐานข้อมูล", ["admin","finance"].includes(state.user?.role) ? '<a class="button button-primary" href="#/new"><i class="fa-solid fa-plus"></i> สร้างใบสั่งจ่าย</a>' : "")}
    <section class="kpi-grid">
      <div class="kpi-card"><div class="kpi-top"><span>รอตรวจสอบ</span><div class="kpi-icon"><i class="fa-solid fa-magnifying-glass"></i></div></div><div class="kpi-value">${Number(s.pending_review_documents || 0).toLocaleString("th-TH")}</div><div class="kpi-foot">รอผู้ตรวจสอบดำเนินการ</div></div>
      <div class="kpi-card"><div class="kpi-top"><span>รออนุมัติขั้นสุดท้าย</span><div class="kpi-icon"><i class="fa-solid fa-stamp"></i></div></div><div class="kpi-value">${Number(s.pending_final_approval || 0).toLocaleString("th-TH")}</div><div class="kpi-foot">รอผู้ดูแลระบบอนุมัติ</div></div>
      <div class="kpi-card"><div class="kpi-top"><span>อนุมัติแล้ว</span><div class="kpi-icon"><i class="fa-solid fa-circle-check"></i></div></div><div class="kpi-value">${Number(s.approved_documents || 0).toLocaleString("th-TH")}</div><div class="kpi-foot">เอกสารผ่านขั้นตอนอนุมัติ</div></div>
      <div class="kpi-card"><div class="kpi-top"><span>เอกสารทั้งหมด</span><div class="kpi-icon"><i class="fa-solid fa-file-lines"></i></div></div><div class="kpi-value">${Number(s.total_documents || 0).toLocaleString("th-TH")}</div><div class="kpi-foot">จำนวนใบสั่งจ่ายในฐานข้อมูล</div></div>
      <div class="kpi-card"><div class="kpi-top"><span>เอกสารที่ออกแล้ว</span><div class="kpi-icon"><i class="fa-solid fa-file-circle-check"></i></div></div><div class="kpi-value">${Number(s.issued_documents || 0).toLocaleString("th-TH")}</div><div class="kpi-foot">ยังไม่ใช่สถานะการจ่ายเงินจริง</div></div>
      <div class="kpi-card"><div class="kpi-top"><span>เอกสารยกเลิก</span><div class="kpi-icon"><i class="fa-solid fa-ban"></i></div></div><div class="kpi-value">${Number(s.cancelled_documents || 0).toLocaleString("th-TH")}</div><div class="kpi-foot">เก็บประวัติไว้ตรวจสอบย้อนหลัง</div></div>
      <div class="kpi-card"><div class="kpi-top"><span>ยอดใบสั่งจ่ายเดือนนี้</span><div class="kpi-icon"><i class="fa-solid fa-coins"></i></div></div><div class="kpi-value">${money(s.amount_this_month || 0)}</div><div class="kpi-foot">บาท · นับเฉพาะเอกสารที่ยังไม่ยกเลิก</div></div>
    </section>
    <div class="quick-grid">${quickCards}</div>
    <section class="panel">
      <div class="panel-head"><h2>เอกสารที่ออกล่าสุด</h2><a class="small doc-number" href="#/payments">ดูทะเบียนทั้งหมด <i class="fa-solid fa-arrow-right"></i></a></div>
      ${data.recent?.length ? '<div class="data-table-wrap"><table><thead><tr><th>เลขที่เอกสาร</th><th>วันที่</th><th>ผู้รับเงิน</th><th>วิธีจ่าย</th><th>จำนวนเงิน</th><th>สถานะเอกสาร</th><th>สถานะอนุมัติ</th></tr></thead><tbody>' + paymentRows(data.recent) + '</tbody></table></div>' : emptyState("ยังไม่มีรายการในระบบ", "เริ่มจัดทำใบสั่งจ่ายเพื่อให้ข้อมูลจริงปรากฏในหน้านี้", '<a class="button button-primary" href="#/new">จัดทำใบสั่งจ่าย</a>')}
    </section>
    <div class="notice info" style="margin-top:18px"><i class="fa-solid fa-circle-info"></i><div>ยอดบน Dashboard เป็นยอดจากใบสั่งจ่ายที่บันทึกจริงในฐานข้อมูลเท่านั้น ระบบ Phase 1 ยังไม่บันทึกผลการจ่ายเงินจริงหรือการเคลียร์เช็ค</div></div>`;
}

async function renderPayments() {
  const content = $("#page-content");
  content.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังค้นหาเอกสาร</div>';
  const params = new URLSearchParams(location.hash.includes("?") ? location.hash.split("?")[1] : "");
  const q = params.get("q") || "";
  const data = await api("/api/payments?q=" + encodeURIComponent(q));
  content.innerHTML = `
    ${pageHeading("ทะเบียนใบสั่งจ่าย", "ค้นหาเอกสารที่ออกเลขที่แล้วและดูสถานะล่าสุด", '<a class="button button-primary" href="#/new"><i class="fa-solid fa-plus"></i> สร้างใบสั่งจ่าย</a>')}
    <section class="panel">
      <div class="panel-body">
        <form id="search-form" class="search-row">
          <div class="search-box"><i class="fa-solid fa-magnifying-glass"></i><input id="payment-search" class="control" value="${esc(q)}" placeholder="ค้นหาเลขที่เอกสาร ชื่อผู้รับเงิน หรือรายละเอียด" /></div>
          <button class="button button-outline" type="submit"><i class="fa-solid fa-search"></i> ค้นหา</button>
        </form>
        <div class="data-table-wrap">
          ${data.payments?.length ? '<table><thead><tr><th>เลขที่เอกสาร</th><th>วันที่</th><th>ผู้รับเงิน</th><th>วิธีจ่าย</th><th>จำนวนเงิน</th><th>สถานะเอกสาร</th><th>สถานะอนุมัติ</th></tr></thead><tbody>' + paymentRows(data.payments) + '</tbody></table>' : emptyState("ไม่พบเอกสาร", q ? "ไม่พบข้อมูลที่ตรงกับคำค้นหา" : "ยังไม่มีเอกสารในทะเบียน")}
        </div>
        <div class="help" style="margin-top:12px">แสดงไม่เกิน 100 รายการล่าสุด · คลิกเลขที่เอกสารเพื่อดูรายละเอียดและสั่งพิมพ์</div>
      </div>
    </section>`;
}

function renderNewPayment() {
  const content = $("#page-content");
  content.innerHTML = `
    ${pageHeading("จัดทำใบสั่งจ่าย", "กรอกข้อมูลตามเอกสารประกอบจริง ระบบจะออกเลขที่เอกสารจากฐานข้อมูล", '<a class="button button-outline" href="#/payments"><i class="fa-solid fa-arrow-left"></i> ทะเบียนเอกสาร</a>')}
    <form id="payment-form" class="form-card">
      <section class="form-section">
        <h2 class="section-title"><i class="fa-solid fa-file-signature"></i> ข้อมูลเอกสาร</h2>
        <div class="form-grid">
          <div class="field"><label for="documentDate">วันที่เอกสาร <span class="required">*</span></label><input class="control" id="documentDate" name="documentDate" type="date" value="${bkkToday()}" required /></div>
          <div class="field"><label>เลขที่เอกสาร</label><input class="control" value="ระบบจะออกเลขที่อัตโนมัติเมื่อบันทึก" disabled /></div>
          <div class="field full"><label for="purpose">รายละเอียด / วัตถุประสงค์การจ่าย <span class="required">*</span></label><textarea class="control" id="purpose" name="purpose" maxlength="500" required></textarea></div>
          <div class="field"><label for="sourceDocumentNo">เลขที่เอกสารอ้างอิง</label><input class="control" id="sourceDocumentNo" name="sourceDocumentNo" maxlength="80" /></div>
          <div class="field"><label for="budgetCode">รหัสงบประมาณ / หมวดรายจ่าย</label><input class="control" id="budgetCode" name="budgetCode" maxlength="80" /></div>
        </div>
      </section>
      <section class="form-section">
        <h2 class="section-title"><i class="fa-solid fa-user"></i> ข้อมูลผู้รับเงิน</h2>
        <div class="form-grid">
          <div class="field"><label for="payeeName">ชื่อผู้รับเงิน / บริษัท <span class="required">*</span></label><input class="control" id="payeeName" name="payeeName" maxlength="200" autocomplete="off" required /></div>
          <div class="field"><label for="payeeTaxId">เลขประจำตัวผู้เสียภาษี (ถ้ามี)</label><input class="control" id="payeeTaxId" name="payeeTaxId" maxlength="30" inputmode="numeric" /></div>
        </div>
      </section>
      <section class="form-section">
        <h2 class="section-title"><i class="fa-solid fa-coins"></i> รายละเอียดการจ่ายเงิน</h2>
        <div class="form-grid">
          <div class="field"><label for="amount">จำนวนเงิน (บาท) <span class="required">*</span></label><input class="control amount-control" id="amount" name="amount" type="text" inputmode="decimal" maxlength="16" required /><span class="help">ระบุทศนิยมได้ไม่เกิน 2 ตำแหน่ง ระบบจัดเก็บเป็นสตางค์เพื่อป้องกันความคลาดเคลื่อน</span></div>
          <div class="field"><label for="paymentMethod">วิธีการจ่ายเงิน <span class="required">*</span></label><select class="control" id="paymentMethod" name="paymentMethod" required><option value="transfer">โอนเงิน</option><option value="cheque">เช็ค</option><option value="cash">เงินสด</option></select></div>
          <div class="field full" id="cheque-note" hidden><div class="notice"><i class="fa-solid fa-triangle-exclamation"></i><div>Phase 1 บันทึกวิธีชำระเงินเป็นเช็คเท่านั้น ยังไม่ได้ออกเลขที่เช็คหรือสร้างแบบเช็คธนาคารจริง ฟังก์ชันททะเบียนเช็คจะพัฒนาในระยะถัดไป</div></div></div>
          <div class="field full"><label for="note">หมายเหตุ</label><textarea class="control" id="note" name="note" maxlength="1000"></textarea></div>
        </div>
      </section>
      <div class="form-actions">
        <a class="button button-outline" href="#/payments">ยกเลิก</a>
        <button class="button button-primary" type="submit"><i class="fa-solid fa-file-circle-check"></i> บันทึกและออกเลขที่เอกสาร</button>
      </div>
    </form>
    <div class="notice info" style="margin-top:16px"><i class="fa-solid fa-shield-halved"></i><div>เมื่อบันทึกแล้ว ระบบจะสร้างเลขที่ใบสั่งจ่ายถาวรและส่งเข้าคิวตรวจสอบโดยผู้ตรวจสอบ จากนั้นจึงเข้าสู่ขั้นอนุมัติขั้นสุดท้าย ทะเบียนเช็คจะเปิดให้ใช้งานเมื่อเอกสารได้รับอนุมัติแล้ว</div></div>`;
  $("#paymentMethod").addEventListener("change", (event) => {
    $("#cheque-note").hidden = event.target.value !== "cheque";
  });
}

async function renderPaymentDetail(id) {
  const content = $("#page-content");
  content.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังอ่านเอกสาร</div>';
  const data = await api("/api/payments/" + encodeURIComponent(id));
  state.currentPayment = data.payment;
  const p = data.payment;
  content.innerHTML = `
    ${pageHeading("รายละเอียดใบสั่งจ่าย", "ตรวจสอบรายละเอียดเอกสารที่บันทึกไว้", '<a class="button button-outline" href="#/payments"><i class="fa-solid fa-arrow-left"></i> กลับทะเบียน</a>')}
    <section class="panel">
      <div class="panel-head"><div><div class="doc-number">${esc(p.document_no)}</div><div class="small muted">${esc(dateThai(p.document_date))}</div></div>${statusLabel(p.status)}</div>
      <div class="panel-body">
        ${p.status === "cancelled" ? '<div class="notice danger" style="margin-bottom:18px"><i class="fa-solid fa-ban"></i><div><strong>เอกสารนี้ถูกยกเลิก</strong><br>' + esc(p.cancel_reason || "") + '</div></div>' : ""}
        <div class="detail-grid">
          <div class="detail-item"><span>ผู้รับเงิน</span><strong>${esc(p.payee_name)}</strong></div>
          <div class="detail-item"><span>เลขประจำตัวผู้เสียภาษี</span><strong>${esc(p.payee_tax_id || "—")}</strong></div>
          <div class="detail-item"><span>รายละเอียด / วัตถุประสงค์</span><strong>${esc(p.purpose)}</strong></div>
          <div class="detail-item"><span>เลขที่เอกสารอ้างอิง</span><strong>${esc(p.source_document_no || "—")}</strong></div>
          <div class="detail-item"><span>วิธีการจ่ายเงิน</span><strong>${esc(methodLabel(p.payment_method))}</strong></div>
          <div class="detail-item"><span>สถานะการอนุมัติ</span><strong>${approvalStatusText(p.approval_status)}</strong></div>
          <div class="detail-item"><span>รหัสงบประมาณ</span><strong>${esc(p.budget_code || "—")}</strong></div>
          <div class="detail-item"><span>จำนวนเงิน</span><strong style="font-size:25px;color:var(--navy)">${money(p.amount_satang)} บาท</strong></div>
          <div class="detail-item"><span>ผู้จัดทำ</span><strong>${esc(p.created_by_name || "—")}</strong></div>
          <div class="detail-item"><span>บันทึกเมื่อ</span><strong>${esc(new Date(p.created_at).toLocaleString("th-TH"))}</strong></div>
          <div class="detail-item"><span>หมายเหตุ</span><strong>${esc(p.note || "—")}</strong></div>
        </div>
        <div class="notice info" style="margin-top:18px"><i class="fa-solid fa-circle-info"></i><div>สถานะ “ออกเอกสารแล้ว” หมายถึงมีการสร้างใบสั่งจ่ายในระบบ ส่วนสถานะอนุมัติเป็นกระบวนการพิจารณาภายใน ไม่ใช่หลักฐานการจ่ายเงินจริง</div></div>
        ${p.payment_method === "cheque" ? '<div class="notice" style="margin-top:12px"><i class="fa-solid fa-money-check"></i><div>รายการนี้ใช้วิธีชำระเงินเป็นเช็ค ทะเบียนเลขที่เช็คจะเปิดให้ลงทะเบียนเมื่อเอกสารได้รับอนุมัติแล้ว <a href="#/cheques">ไปทะเบียนเช็ค</a></div></div>' : ""}
        <div class="form-actions" style="padding:20px 0 0;background:transparent">
          <button class="button button-outline" data-action="print" data-id="${esc(p.id)}" data-paper="A4"><i class="fa-solid fa-file-pdf"></i> พิมพ์ A4</button>
          <button class="button button-primary" data-action="print" data-id="${esc(p.id)}" data-paper="80mm"><i class="fa-solid fa-print"></i> พิมพ์ผ่าน Chrome</button>
          <button class="button button-gold" data-action="print-ble" data-id="${esc(p.id)}" ${state.printer?.isConnected() ? "" : "disabled"}><i class="fa-brands fa-bluetooth-b"></i> Bluetooth JP80</button>
          ${p.status === "issued" && p.approval_status === "not_required" && ["admin","finance"].includes(state.user?.role) ? '<button class="button button-outline" data-action="submit-approval" data-id="' + esc(p.id) + '"><i class="fa-solid fa-stamp"></i> ส่งเข้ากระบวนการอนุมัติ</button>' : ""}
          ${p.status === "issued" && state.user?.role === "admin" ? '<button class="button button-danger" data-action="cancel" data-id="' + esc(p.id) + '"><i class="fa-solid fa-ban"></i> ยกเลิกเอกสาร</button>' : ""}
        </div>
      </div>
    </section>`;
}

async function renderSettings() {
  const content = $("#page-content");
  content.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังอ่านการตั้งค่า</div>';
  const data = await api("/api/settings");
  state.settings = data.settings;
  const s = data.settings;
  const imagePreview = s.garudaAvailable
    ? '<img class="garuda-preview" src="/api/branding/garuda?v=' + Date.now() + '" alt="ตราครุฑที่อัปโหลด" />'
    : '<div class="empty-state"><i class="fa-regular fa-image"></i><strong>ยังไม่มีไฟล์ตราครุฑ</strong><p>อัปโหลดไฟล์ PNG ที่ได้รับอนุญาตก่อนเปิดใช้งาน</p></div>';
  content.innerHTML = `
    ${pageHeading("ตั้งค่าระบบ", "กำหนดหัวเอกสารและตัวเลือกการพิมพ์ระดับหน่วยงาน")}
    <div class="settings-layout">
      <form id="settings-form" class="form-card">
        <section class="form-section">
          <h2 class="section-title"><i class="fa-solid fa-building-columns"></i> ข้อมูลหน่วยงาน</h2>
          <div class="form-grid">
            <div class="field full"><label for="organizationName">ชื่อหน่วยงาน <span class="required">*</span></label><input class="control" id="organizationName" name="organizationName" value="${esc(s.organizationName)}" maxlength="200" required /></div>
            <div class="field full"><label for="organizationUnit">ฝ่าย / กอง / แผนก</label><input class="control" id="organizationUnit" name="organizationUnit" value="${esc(s.organizationUnit)}" maxlength="150" /></div>
            <div class="field full"><label for="organizationAddress">ที่อยู่หน่วยงาน</label><textarea class="control" id="organizationAddress" name="organizationAddress" maxlength="500">${esc(s.organizationAddress)}</textarea></div>
          </div>
        </section>
        <section class="form-section">
          <h2 class="section-title"><i class="fa-solid fa-signature"></i> ข้อมูลผู้มีอำนาจลงนาม</h2>
          <div class="form-grid">
            <div class="field"><label for="signerName">ชื่อผู้มีอำนาจลงนาม</label><input class="control" id="signerName" name="signerName" value="${esc(s.signerName)}" maxlength="150" /></div>
            <div class="field"><label for="signerTitle">ตำแหน่ง</label><input class="control" id="signerTitle" name="signerTitle" value="${esc(s.signerTitle)}" maxlength="150" /></div>
          </div>
        </section>
        <section class="form-section">
          <h2 class="section-title"><i class="fa-solid fa-stamp"></i> ตราสัญลักษณ์บนเอกสาร</h2>
          <div class="switch-row">
            <div class="switch-copy"><strong>แสดงตราครุฑแทนโลโก้</strong><small>ใช้กับแม่แบบเอกสารของระบบทุกครั้งที่พิมพ์</small></div>
            <input class="switch" id="garudaEnabled" name="garudaEnabled" type="checkbox" ${s.garudaEnabled ? "checked" : ""} />
          </div>
          <div class="help" style="margin-top:12px">ระบบจะไม่สร้างหรือใช้ภาพตราครุฑตัวอย่าง ต้องอัปโหลดไฟล์ PNG ที่หน่วยงานมีสิทธิ์ใช้งาน</div>
        </section>
        <div class="form-actions"><button class="button button-primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> บันทึกการตั้งค่า</button></div>
      </form>
      <div class="panel">
        <div class="panel-head"><h2>ไฟล์ตราครุฑ</h2></div>
        <div class="panel-body">
          ${imagePreview}
          <form id="garuda-form">
            <div class="field"><label for="garudaFile">อัปโหลดไฟล์ตราครุฑ (PNG)</label><input class="control" type="file" id="garudaFile" name="image" accept="image/png" required /><span class="help">PNG เท่านั้น ขนาดไม่เกิน 2 MB</span></div>
            <button class="button button-outline" type="submit" style="width:100%;margin-top:13px"><i class="fa-solid fa-cloud-arrow-up"></i> อัปโหลดไปยัง Cloudflare R2</button>
          </form>
          <div class="notice info" style="margin-top:17px"><i class="fa-solid fa-lock"></i><div>ไฟล์จัดเก็บใน R2 แบบ private และเรียกผ่าน API ที่ต้องเข้าสู่ระบบ</div></div>
        </div>
      </div>
    </div>`;
}

async function renderPrinter() {
  const content = $("#page-content");
  const bleSupported = Boolean(window.isSecureContext && "bluetooth" in navigator);
  let availabilityText = bleSupported ? "Web Bluetooth API พร้อมให้เรียกใช้งาน" : "ต้องใช้ Chrome ที่รองรับ Web Bluetooth บน HTTPS";
  if (bleSupported && navigator.bluetooth.getAvailability) {
    try {
      const available = await navigator.bluetooth.getAvailability();
      availabilityText = available ? "Bluetooth ของอุปกรณ์พร้อมใช้งาน" : "Bluetooth ยังไม่พร้อมใช้งานในอุปกรณ์";
    } catch {
      availabilityText = "เบราว์เซอร์ไม่สามารถตรวจสอบสถานะ Bluetooth ได้";
    }
  }
  const connected = Boolean(state.printer?.isConnected());
  const deviceName = connected ? (state.printer.device?.name || "อุปกรณ์ BLE") : "";
  const lastError = state.printer?.lastError || "";
  content.innerHTML = `
    ${pageHeading("ศูนย์จัดการเครื่องพิมพ์", "เชื่อมต่อและส่งคำสั่ง ESC/POS ผ่าน Bluetooth จาก Android Chrome")}
    <section class="panel" style="margin-bottom:18px">
      <div class="panel-head"><h2><i class="fa-solid fa-print" style="color:var(--gold)"></i> เครื่องพิมพ์ที่กำหนด</h2><span class="status status-issued">JP80 · 80 มม.</span></div>
      <div class="panel-body">
        <div style="font-size:26px;font-weight:700;color:var(--navy)">JP80</div>
        <div class="muted small" style="margin:3px 0 18px">เครื่องพิมพ์ความร้อน · ESC/POS · Bluetooth</div>
        <div class="printer-specs">
          <div class="printer-spec"><span>หน้ากว้างพิมพ์</span><strong>72 มม.</strong></div>
          <div class="printer-spec"><span>ความกว้างกระดาษ</span><strong>79.5 ± 0.5 มม.</strong></div>
          <div class="printer-spec"><span>ความเร็วพิมพ์</span><strong>160 มม./วินาที</strong></div>
          <div class="printer-spec"><span>ความละเอียด</span><strong>512 จุด/เส้น</strong></div>
          <div class="printer-spec"><span>คำสั่งเครื่องพิมพ์</span><strong>ESC/POS raster</strong></div>
          <div class="printer-spec"><span>ชุดตัดกระดาษ</span><strong>ส่งคำสั่งตัดหลังส่งข้อมูล</strong></div>
        </div>
      </div>
    </section>
    <div class="settings-layout">
      <section class="panel">
        <div class="panel-head"><h2><i class="fa-brands fa-bluetooth-b"></i> การเชื่อมต่อ Bluetooth BLE</h2>
          ${connected ? '<span class="status status-issued"><i class="fa-solid fa-circle"></i> เชื่อมต่อแล้ว</span>' : '<span class="status status-cancelled">ยังไม่เชื่อมต่อ</span>'}
        </div>
        <div class="panel-body">
          <div class="detail-item"><span>สถานะการเชื่อมต่อจริง</span><strong id="printer-connection">${connected ? "เชื่อมต่อแล้ว · " + esc(deviceName) : "ยังไม่มีการเชื่อมต่อ"}</strong></div>
          <div class="detail-item"><span>เบราว์เซอร์</span><strong>${esc(availabilityText)}</strong></div>
          <div class="detail-item"><span>โปรไฟล์ GATT ที่ใช้ทดลอง</span><strong>JP80H-UB candidate profile</strong></div>
          <div class="notice info" style="margin-top:14px"><i class="fa-solid fa-circle-info"></i><div>ข้อมูลสินค้ายืนยันรุ่น JP80 และ ESC/POS แต่ไม่ระบุโปรไฟล์ BLE/Classic SPP โปรไฟล์ GATT ที่ระบบลองใช้เป็นโปรไฟล์ของ JP80H-UB จาก SDK ภายนอก หากเครื่องจริงใช้โปรไฟล์อื่น ระบบจะปฏิเสธการเชื่อมต่อ ไม่แสดงสถานะสำเร็จ และจะไม่ส่งข้อมูลพิมพ์</div></div>
          ${lastError ? '<div class="notice danger" style="margin-top:12px"><i class="fa-solid fa-triangle-exclamation"></i><div>' + esc(lastError) + '</div></div>' : ""}
          ${connected
            ? '<button class="button button-danger" data-action="disconnect-ble" style="width:100%;margin-top:16px"><i class="fa-solid fa-link-slash"></i> ตัดการเชื่อมต่อ</button>'
            : '<button class="button button-primary" data-action="connect-ble" ' + (bleSupported ? "" : "disabled") + ' style="width:100%;margin-top:16px"><i class="fa-brands fa-bluetooth-b"></i> เชื่อมต่อเครื่องพิมพ์ JP80</button>'}
          <button class="button button-gold" data-action="test-print-ble" ${connected ? "" : "disabled"} style="width:100%;margin-top:10px"><i class="fa-solid fa-print"></i> พิมพ์หน้าทดสอบผ่าน Bluetooth</button>
        </div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>ขั้นตอนทดสอบบน Android</h2></div>
        <div class="panel-body">
          <ol style="padding-left:22px;margin-top:0;line-height:1.7">
            <li>เปิด Bluetooth ของโทรศัพท์</li>
            <li>เปิดเครื่องพิมพ์ JP80 และวางกระดาษ</li>
            <li>กดปุ่มเชื่อมต่อและเลือกอุปกรณ์ในหน้าต่าง Chrome</li>
            <li>ระบบจะตรวจ GATT service และช่องทางรับข้อมูลก่อนยืนยันเชื่อมต่อ</li>
            <li>พิมพ์หน้าทดสอบ แล้วตรวจผลจริงบนกระดาษ</li>
          </ol>
          <div class="notice danger"><i class="fa-solid fa-triangle-exclamation"></i><div>การส่ง ESC/POS สำเร็จหมายถึงเบราว์เซอร์ส่งข้อมูลเข้า BLE characteristic แล้วเท่านั้น ไม่ใช่การยืนยันว่ามีกระดาษออกจากเครื่องจริง ต้องตรวจสอบผลพิมพ์ทางกายภาพ</div></div>
          <button class="button button-outline" data-action="ble-check" style="width:100%;margin-top:12px"><i class="fa-solid fa-rotate"></i> ตรวจสอบ Web Bluetooth API</button>
          <div class="help" style="margin-top:12px">หาก Chrome ไม่พบเครื่อง หรือไม่พบ service ให้สอบถามผู้ขายว่าเป็น BLE GATT หรือ Bluetooth Classic SPP และขอ UUID ที่ถูกต้อง</div>
        </div>
      </section>
    </div>
    <div class="notice info" style="margin-top:18px"><i class="fa-solid fa-ruler-horizontal"></i><div>แม่แบบ Bluetooth ใช้ภาพพิมพ์ raster กว้าง 512 จุด (72 มม. ตามสเปก) พร้อมส่งคำสั่ง feed และ cutter หลังข้อมูลใบสั่งจ่าย ไม่ใช้การหมุนเอกสารเพื่ออ้างว่าสามารถพิมพ์เช็คธนาคารเต็มขนาดบนกระดาษ 80 มม. ได้</div></div>
    <div style="margin-top:16px"><button class="button button-outline" data-action="test-print" style="width:100%"><i class="fa-solid fa-print"></i> เปิดหน้าพิมพ์ผ่าน Android print service (ทางเลือก)</button></div>`;
}

async function connectBlePrinter() {
  if (!window.isSecureContext) {
    await notify("ต้องเปิดเว็บไซต์ผ่าน HTTPS", "Web Bluetooth ไม่อนุญาตการเชื่อมต่อจากเว็บไซต์ที่ไม่ปลอดภัย", "warning");
    return;
  }
  const printer = new JP80BlePrinter(({ status, error, deviceName }) => {
    const label = $("#printer-connection");
    if (label) label.textContent = status === "connected" ? "เชื่อมต่อแล้ว · " + (deviceName || "อุปกรณ์ BLE") : status === "connecting" ? "กำลังเชื่อมต่อ..." : "ยังไม่มีการเชื่อมต่อ";
  });
  state.printer = printer;
  try {
    // Invoke requestDevice synchronously from this click gesture before awaiting anything else.
    const connectPromise = printer.connect();
    const deviceName = await connectPromise;
    await notify("เชื่อมต่อ Bluetooth แล้ว", "เชื่อมต่อ GATT กับ " + deviceName + " และพบช่องทางรับข้อมูลแล้ว", "success");
  } catch (error) {
    state.printer = null;
    await notify("เชื่อมต่อเครื่องพิมพ์ไม่ได้", error.message, "error");
  } finally {
    if (pageFromHash().page === "printer" && $("#page-content")) await renderPrinter();
  }
}

async function disconnectBlePrinter() {
  try {
    await state.printer?.disconnect();
    state.printer = null;
    await notify("ตัดการเชื่อมต่อแล้ว", "Bluetooth GATT ถูกตัดการเชื่อมต่อแล้ว", "success");
  } catch (error) {
    await notify("ตัดการเชื่อมต่อไม่สำเร็จ", error.message, "error");
  }
  if (pageFromHash().page === "printer") await renderPrinter();
}

async function printBluetoothPayment(id) {
  const printer = state.printer;
  if (!printer?.isConnected()) {
    await notify("ยังไม่ได้เชื่อมต่อ JP80", "ไปที่ศูนย์เครื่องพิมพ์และเชื่อมต่อ Bluetooth ก่อน", "warning");
    return;
  }
  try {
    const [documentResult, settingResult] = await Promise.all([
      api("/api/payments/" + encodeURIComponent(id)),
      api("/api/settings"),
    ]);
    const payment = documentResult.payment;
    const settings = settingResult.settings;
    if (!settings.organizationName) throw new Error("กรุณาตั้งค่าชื่อหน่วยงานก่อนพิมพ์");
    const canvas = await buildPaymentCanvas(payment, settings);
    await printer.printCanvas(canvas, { cut: true, threshold: 185 });
    try {
      await api("/api/prints", {
        method: "POST",
        body: JSON.stringify({ documentId: id, paperSize: "80mm", action: "bluetooth_transfer_completed" }),
      });
    } catch (logError) {
      await notify("ส่งข้อมูลพิมพ์แล้ว แต่บันทึกประวัติไม่สำเร็จ", logError.message, "warning");
      return;
    }
    await notify("ส่งคำสั่งพิมพ์ผ่าน Bluetooth แล้ว", "ส่งข้อมูล ESC/POS และคำสั่งตัดกระดาษไปยัง BLE characteristic แล้ว โปรดตรวจสอบว่ากระดาษออกจาก JP80 จริง", "success");
  } catch (error) {
    await notify("ส่งข้อมูลพิมพ์ไม่สำเร็จ", error.message, "error");
  }
}

async function testPrintBluetooth() {
  const printer = state.printer;
  if (!printer?.isConnected()) {
    await notify("ยังไม่ได้เชื่อมต่อ JP80", "กรุณาเชื่อมต่อ Bluetooth ก่อน", "warning");
    return;
  }
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const canvas = buildTestCanvas();
    await printer.printCanvas(canvas, { cut: true, threshold: 185 });
    await notify("ส่งหน้าทดสอบผ่าน Bluetooth แล้ว", "ระบบส่งข้อมูลทดสอบและคำสั่งตัดกระดาษแล้ว กรุณาตรวจสอบผลจริงจากเครื่องพิมพ์", "success");
  } catch (error) {
    await notify("พิมพ์หน้าทดสอบไม่สำเร็จ", error.message, "error");
  }
}

async function renderPage() {
  const route = pageFromHash();
  const title = pageMeta[route.page]?.[0] || (route.page === "payment" ? "รายละเอียดใบสั่งจ่าย" : "ภาพรวมระบบ");
  const topTitle = $(".topbar-title");
  const topSubtitle = $(".topbar-subtitle");
  if (topTitle) topTitle.textContent = title;
  if (topSubtitle) topSubtitle.textContent = pageMeta[route.page]?.[1] || "ระบบบริหารการจ่ายเงินและเอกสารการเงิน";
  document.querySelectorAll(".nav-link, .mobile-nav a").forEach((link) => {
    const href=link.getAttribute("href")||"";
    link.classList.toggle("active",href==="#/"+route.page);
  });
  try {
    if (route.page === "dashboard") await renderDashboard();
    else if (route.page === "new") renderNewPayment();
    else if (route.page === "payments") await renderPayments();
    else if (route.page === "payment" && route.id) await renderPaymentDetail(route.id);
    else if (route.page === "settings") await renderSettings();
    else if (route.page === "printer") await renderPrinter();
    else if (["approvals","cheques","reports","users"].includes(route.page)) {
      await renderPhase2Page(route.page,$("#page-content"),state.user);
    } else location.hash = "#/dashboard";
  } catch (error) {
    if (error.status === 401) {
      state.user = null;
      renderLogin();
      return;
    }
    const content = $("#page-content");
    if (content) content.innerHTML = '<div class="notice danger"><i class="fa-solid fa-triangle-exclamation"></i><div><strong>ไม่สามารถโหลดข้อมูลได้</strong><br>' + esc(error.message) + '</div></div><button class="button button-outline" data-action="retry" style="margin-top:14px">ลองอีกครั้ง</button>';
  }
}

function renderAuthFrame(title, description, formHtml) {
  app.innerHTML = `
    <div class="auth-page">
      <section class="auth-brand">
        <div><div class="auth-emblem"><i class="fa-solid fa-landmark"></i></div><h1>TNBJO</h1><p>ระบบบริหารการจ่ายเงินและจัดทำเอกสารการเงิน ผ่านเว็บแอปสำหรับการใช้งานภายในหน่วยงาน</p></div>
        <div class="auth-foot">Powered by TNBJO · Secure Financial Documents</div>
      </section>
      <section class="auth-form-wrap"><form id="auth-form" class="auth-form">
        <div class="brand-mark" style="margin-bottom:22px"><i class="fa-solid fa-landmark"></i></div>
        <h2>${title}</h2><p>${description}</p>
        ${formHtml}
      </form></section>
    </div>`;
}

function renderLogin() {
  renderAuthFrame("เข้าสู่ระบบ", "กรุณาเข้าสู่ระบบด้วยบัญชีที่ผู้ดูแลกำหนด", `
    <div class="field"><label for="loginUsername">ชื่อผู้ใช้</label><input class="control" id="loginUsername" name="username" autocomplete="username" required /></div>
    <div class="field"><label for="loginPassword">รหัสผ่าน</label><input class="control" id="loginPassword" name="password" type="password" autocomplete="current-password" required /></div>
    <button class="button button-primary" type="submit"><i class="fa-solid fa-right-to-bracket"></i> เข้าสู่ระบบ</button>
  `);
}

function renderSetup() {
  renderAuthFrame("เริ่มต้นระบบ", "สร้างบัญชีผู้ดูแลระบบบัญชีแรก โดยใช้รหัสเริ่มต้นที่ตั้งไว้ใน Cloudflare Secret", `
    <div class="notice info" style="margin-bottom:16px"><i class="fa-solid fa-shield-halved"></i><div>ระบบจะอนุญาตให้สร้างผู้ดูแลได้เพียงครั้งเดียว ต้องกำหนด SETUP_SECRET ก่อนใช้งาน</div></div>
    <div class="field"><label for="setupSecret">รหัสเริ่มต้นระบบ (SETUP_SECRET)</label><input class="control" id="setupSecret" name="setupSecret" type="password" autocomplete="off" required /></div>
    <div class="field"><label for="displayName">ชื่อผู้ดูแล</label><input class="control" id="displayName" name="displayName" maxlength="100" required /></div>
    <div class="field"><label for="setupUsername">ชื่อผู้ใช้</label><input class="control" id="setupUsername" name="username" autocomplete="username" minlength="4" maxlength="40" pattern="[A-Za-z0-9._-]+" required /></div>
    <div class="field"><label for="setupPassword">รหัสผ่าน (อย่างน้อย 12 ตัวอักษร)</label><input class="control" id="setupPassword" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required /></div>
    <button class="button button-primary" type="submit"><i class="fa-solid fa-user-shield"></i> สร้างผู้ดูแลระบบ</button>
  `);
}

async function openPrint(id, paper) {
  const popup = window.open("about:blank", "_blank");
  if (!popup) {
    await notify("เบราว์เซอร์ปิดกั้นหน้าพิมพ์", "อนุญาตให้เว็บไซต์เปิดหน้าต่างใหม่ แล้วลองอีกครั้ง", "warning");
    return;
  }
  try {
    const settingsResponse = await api("/api/settings");
    if (!settingsResponse.settings.organizationName) {
      popup.close();
      await notify("กรุณาตั้งค่าหน่วยงานก่อนพิมพ์", "ไปที่เมนูตั้งค่าระบบและระบุชื่อหน่วยงาน", "warning");
      return;
    }
    popup.location.href = "/?print=" + encodeURIComponent(id) + "&paper=" + encodeURIComponent(paper);
  } catch (error) {
    popup.close();
    await notify("เปิดหน้าพิมพ์ไม่ได้", error.message, "error");
  }
}

async function submitLegacyPaymentForApproval(id) {
  const answer=await Swal.fire({
    title:"ส่งเอกสารเข้ากระบวนการอนุมัติ",
    text:"เอกสารเดิมจาก Phase 1 จะถูกส่งไปยังผู้ตรวจสอบก่อน และเข้าสู่ขั้นอนุมัติขั้นสุดท้ายหลังผ่านการตรวจสอบ",
    icon:"question",
    showCancelButton:true,
    confirmButtonText:"ส่งเข้าคิวตรวจสอบ",
    cancelButtonText:"กลับ",
    confirmButtonColor:"#142a45"
  });
  if(!answer.isConfirmed)return;
  try {
    await api("/api/payments/"+encodeURIComponent(id)+"/submit-approval",{method:"POST",body:"{}"});
    await notify("ส่งเอกสารเข้าคิวแล้ว","สถานะการอนุมัติเปลี่ยนเป็นรอตรวจสอบ","success");
    await renderPage();
  } catch(error) {
    await notify("ส่งเอกสารไม่สำเร็จ",error.message,"error");
  }
}

async function cancelPayment(id) {
  const answer = await Swal.fire({
    title: "ยืนยันการยกเลิกเอกสาร",
    input: "textarea",
    inputLabel: "เหตุผลการยกเลิก",
    inputPlaceholder: "ระบุเหตุผลตามข้อเท็จจริง",
    inputAttributes: { maxlength: 500 },
    showCancelButton: true,
    confirmButtonText: "ยืนยันยกเลิก",
    cancelButtonText: "กลับ",
    confirmButtonColor: "#a84242",
    inputValidator: (value) => !value || value.trim().length < 5 ? "กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร" : undefined,
  });
  if (!answer.isConfirmed) return;
  try {
    await api("/api/payments/" + encodeURIComponent(id) + "/cancel", {
      method: "POST", body: JSON.stringify({ reason: answer.value }),
    });
    await notify("ยกเลิกเอกสารแล้ว", "ระบบบันทึกเหตุผลและประวัติการยกเลิกแล้ว", "success");
    await renderPage();
  } catch (error) {
    await notify("ไม่สามารถยกเลิกได้", error.message, "error");
  }
}

function showTestPrint() {
  const popup = window.open("/?testPrint=80", "_blank");
  if (!popup) notify("เบราว์เซอร์ปิดกั้นหน้าพิมพ์", "อนุญาตให้เว็บไซต์เปิดหน้าต่างใหม่ แล้วลองอีกครั้ง", "warning");
}

async function checkBle() {
  if (!("bluetooth" in navigator)) {
    await notify("Chrome นี้ไม่รองรับ Web Bluetooth", "ไม่สามารถเปิดการเชื่อมต่อ BLE จากเว็บไซต์นี้ได้", "warning");
    return;
  }
  try {
    const available = navigator.bluetooth.getAvailability ? await navigator.bluetooth.getAvailability() : null;
    await notify(
      available === false ? "Bluetooth ยังไม่พร้อมใช้งาน" : "พบ Web Bluetooth API",
      "ผลนี้ยืนยันเฉพาะความพร้อมของ Bluetooth ในเบราว์เซอร์ ไม่ได้ยืนยันว่า JP80 รองรับ BLE หรือส่งคำสั่ง ESC/POS ได้ ต้องทราบโปรไฟล์และ UUID จากผู้ขายก่อน",
      "info"
    );
  } catch (error) {
    await notify("ตรวจสอบ BLE ไม่สำเร็จ", error.message, "error");
  }
}

function handleClick(event) {
  const actionElement = event.target.closest("[data-action]");
  if (!actionElement) return;
  const action = actionElement.dataset.action;
  if (action === "logout") {
    event.preventDefault();
    api("/api/auth/logout", { method: "POST", body: "{}" }).finally(() => {
      state.user = null;
      state.printer?.disconnect().catch(() => {});
      state.printer = null;
      renderLogin();
    });
  } else if (action === "retry") {
    renderPage();
  } else if (action === "print") {
    openPrint(actionElement.dataset.id, actionElement.dataset.paper);
  } else if (action === "print-ble") {
    printBluetoothPayment(actionElement.dataset.id);
  } else if (action === "connect-ble") {
    connectBlePrinter();
  } else if (action === "disconnect-ble") {
    disconnectBlePrinter();
  } else if (action === "test-print-ble") {
    testPrintBluetooth();
  } else if (action === "submit-approval") {
    submitLegacyPaymentForApproval(actionElement.dataset.id);
  } else if (action === "cancel") {
    cancelPayment(actionElement.dataset.id);
  } else if (action === "test-print") {
    showTestPrint();
  } else if (action === "ble-check") {
    checkBle();
  } else if (["approval-approve","approval-reject","cheque-issued","cheque-cleared","cheque-void","user-save","user-toggle","user-reset","report-csv"].includes(action)) {
    handlePhase2Action(action,actionElement).catch(error=>notify("ดำเนินการไม่สำเร็จ",error.message,"error"));
  }
}
async function handleSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (!["auth-form", "payment-form", "settings-form", "garuda-form", "search-form", "cheque-form", "report-filter", "user-create-form"].includes(form.id)) return;
  event.preventDefault();

  if (form.id === "search-form") {
    const query = $("#payment-search").value.trim();
    location.hash = "#/payments" + (query ? "?q=" + encodeURIComponent(query) : "");
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    if (["cheque-form","report-filter","user-create-form"].includes(form.id)) {
      await handlePhase2Submit(form);
      return;
    }
    if (form.id === "auth-form") {
      const data = Object.fromEntries(new FormData(form).entries());
      if ($("#setupSecret")) await api("/api/setup", { method: "POST", body: JSON.stringify(data) });
      else await api("/api/auth/login", { method: "POST", body: JSON.stringify(data) });
      const me = await api("/api/auth/me");
      state.user = me.user;
      location.hash = "#/dashboard";
      renderShell();
      await renderPage();
    }

    if (form.id === "payment-form") {
      const data = Object.fromEntries(new FormData(form).entries());
      const result = await api("/api/payments", { method: "POST", body: JSON.stringify(data) });
      await Swal.fire({
        title: "ออกเลขที่เอกสารแล้ว",
        html: '<div style="font-size:22px;font-weight:700;color:#142a45">' + esc(result.payment.document_no) + '</div><div>บันทึกข้อมูลลงฐานข้อมูลเรียบร้อย</div>',
        icon: "success",
        confirmButtonText: "ดูเอกสาร",
        confirmButtonColor: "#142a45",
      });
      location.hash = "#/payment/" + encodeURIComponent(result.payment.id);
    }

    if (form.id === "settings-form") {
      const data = Object.fromEntries(new FormData(form).entries());
      data.garudaEnabled = $("#garudaEnabled").checked;
      const result = await api("/api/settings", { method: "PUT", body: JSON.stringify(data) });
      state.settings = result.settings;
      await notify("บันทึกการตั้งค่าแล้ว", "การตั้งค่าถูกบันทึกลงฐานข้อมูลแล้ว", "success");
      await renderSettings();
    }

    if (form.id === "garuda-form") {
      const file = $("#garudaFile").files[0];
      if (!file) throw new Error("กรุณาเลือกไฟล์ PNG");
      const data = new FormData();
      data.append("image", file);
      await api("/api/settings/garuda", { method: "POST", body: data });
      await notify("อัปโหลดไฟล์แล้ว", "ไฟล์ตราครุฑถูกจัดเก็บใน Cloudflare R2 แล้ว", "success");
      await renderSettings();
    }
  } catch (error) {
    await notify("ดำเนินการไม่สำเร็จ", error.message, "error");
  } finally {
    if (submitButton && submitButton.isConnected) submitButton.disabled = false;
  }
}

function numberThaiUnderMillion(value, forceEd = false) {
  const digits = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
  const places = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
  const text = String(Math.floor(value));
  let output = "";
  for (let i = 0; i < text.length; i += 1) {
    const digit = Number(text[i]);
    const place = text.length - i - 1;
    if (digit === 0) continue;
    if (place === 1) {
      if (digit === 1) output += "สิบ";
      else if (digit === 2) output += "ยี่สิบ";
      else output += digits[digit] + "สิบ";
    } else if (place === 0) {
      if (digit === 1 && (value > 1 || forceEd)) output += "เอ็ด";
      else output += digits[digit];
    } else {
      output += digits[digit] + places[place];
    }
  }
  return output;
}

function numberThai(value, forceEd = false) {
  const n = Math.floor(value);
  if (n < 1000000) return numberThaiUnderMillion(n, forceEd);
  const million = Math.floor(n / 1000000);
  const remainder = n % 1000000;
  return numberThai(million) + "ล้าน" + (remainder ? numberThai(remainder, true) : "");
}
function bahtText(satangValue) {
  const satang = Number(satangValue || 0);
  const baht = Math.floor(satang / 100);
  const coins = satang % 100;
  if (baht === 0 && coins === 0) return "ศูนย์บาทถ้วน";
  const bahtPart = baht ? numberThai(baht) + "บาท" : "";
  return bahtPart + (coins ? numberThai(coins) + "สตางค์" : "ถ้วน");
}

function paymentDocumentHtml(payment, settings, paper) {
  const cancelled = payment.status === "cancelled";
  const garuda = settings.garudaEnabled
    ? '<img class="garuda" src="/api/branding/garuda" alt="ตราครุฑ" />'
    : "";
  const watermark = cancelled ? '<div class="print-watermark">ยกเลิกเอกสาร</div>' : "";
  const orgName = esc(settings.organizationName || "");
  const unit = settings.organizationUnit ? '<div class="print-org-unit">' + esc(settings.organizationUnit) + '</div>' : "";
  const address = settings.organizationAddress ? '<div class="print-org-address">' + esc(settings.organizationAddress) + '</div>' : "";
  if (paper === "80mm") {
    return '<article class="receipt-document">' +
      '<header class="receipt-header ' + (garuda ? "has-garuda" : "no-garuda") + '">' +
        (garuda ? '<div class="receipt-logo">' + garuda + '</div>' : "") +
        '<div class="receipt-org">' +
          '<div class="receipt-org-name">' + orgName + '</div>' + unit + address +
        '</div>' +
      '</header>' +
      '<div class="receipt-title">ใบสั่งจ่ายเงิน</div>' +
      watermark +
      '<div class="receipt-meta">' +
        '<div><strong>เลขที่เอกสาร</strong><br>' + esc(payment.document_no) + '</div>' +
        '<div><strong>วันที่</strong><br>' + esc(dateThai(payment.document_date)) + '</div>' +
      '</div>' +
      '<div class="receipt-rule"></div>' +
      '<section class="receipt-field"><strong>ผู้รับเงิน</strong><div class="receipt-value receipt-payee">' + esc(payment.payee_name) + '</div>' +
        (payment.payee_tax_id ? '<div><strong>เลขประจำตัวผู้เสียภาษี:</strong> ' + esc(payment.payee_tax_id) + '</div>' : "") +
      '</section>' +
      '<section class="receipt-field"><strong>รายละเอียด / วัตถุประสงค์</strong><div class="receipt-value">' + esc(payment.purpose) + '</div></section>' +
      '<div class="receipt-reference">' +
        (payment.source_document_no ? '<div><strong>เอกสารอ้างอิง:</strong> ' + esc(payment.source_document_no) + '</div>' : "") +
        (payment.budget_code ? '<div><strong>รหัสงบประมาณ:</strong> ' + esc(payment.budget_code) + '</div>' : "") +
      '</div>' +
      '<section class="receipt-amount">' +
        '<div class="receipt-amount-label">จำนวนเงิน</div>' +
        '<div class="receipt-amount-value">' + money(payment.amount_satang) + ' บาท</div>' +
        '<div class="receipt-amount-words">(' + esc(bahtText(payment.amount_satang)) + ')</div>' +
      '</section>' +
      '<div class="receipt-payment-method"><strong>วิธีการจ่าย:</strong> ' + esc(methodLabel(payment.payment_method)) + '</div>' +
      (payment.note ? '<div class="receipt-field"><strong>หมายเหตุ:</strong> ' + esc(payment.note) + '</div>' : "") +
      (cancelled ? '<div class="receipt-field receipt-cancel-reason"><strong>เหตุผลยกเลิก:</strong> ' + esc(payment.cancel_reason || "—") + '</div>' : "") +
      '<section class="receipt-signatures">' +
        '<div class="receipt-signature-block"><div class="receipt-signature-title">ผู้จัดทำ</div><div class="receipt-signature-space"></div><div class="receipt-signature-line"></div><div class="receipt-signature-name">(' + esc(payment.created_by_name || "") + ')</div><div class="receipt-signature-date">วันที่ ................................</div></div>' +
        '<div class="receipt-signature-block"><div class="receipt-signature-title">ผู้มีอำนาจลงนาม</div><div class="receipt-signature-space"></div><div class="receipt-signature-line"></div><div class="receipt-signature-name">(' + esc(settings.signerName || "") + ')</div><div class="receipt-signature-position">' + esc(settings.signerTitle || "") + '</div><div class="receipt-signature-date">วันที่ ................................</div></div>' +
      '</section>' +
      '<div class="receipt-footer">เอกสารที่จัดทำผ่านระบบ TNBJO</div>' +
      '</article>';
  }
  return '<article class="a4-document">' +
    '<header class="a4-header ' + (garuda ? "has-garuda" : "no-garuda") + '">' +
      (garuda ? '<div class="a4-logo">' + garuda + '</div>' : "") +
      '<div class="a4-heading-text">' +
        '<div class="a4-org-name">' + orgName + '</div>' + unit + address +
        '<div class="a4-title">ใบสั่งจ่ายเงิน</div>' +
      '</div>' +
    '</header>' +
    watermark +
    '<div class="a4-meta"><div><strong>เลขที่เอกสาร:</strong> ' + esc(payment.document_no) + '</div><div><strong>วันที่:</strong> ' + esc(dateThai(payment.document_date)) + '</div></div>' +
    '<table class="print-table"><tbody>' +
      '<tr><th>ผู้รับเงิน</th><td>' + esc(payment.payee_name) + '</td><th>เลขประจำตัวผู้เสียภาษี</th><td>' + esc(payment.payee_tax_id || "—") + '</td></tr>' +
      '<tr><th>รายละเอียด / วัตถุประสงค์</th><td colspan="3">' + esc(payment.purpose) + '</td></tr>' +
      '<tr><th>เอกสารอ้างอิง</th><td>' + esc(payment.source_document_no || "—") + '</td><th>วิธีการจ่ายเงิน</th><td>' + esc(methodLabel(payment.payment_method)) + '</td></tr>' +
      '<tr><th>รหัสงบประมาณ</th><td>' + esc(payment.budget_code || "—") + '</td><th>จำนวนเงิน (บาท)</th><td class="print-right a4-amount">' + money(payment.amount_satang) + '</td></tr>' +
      '<tr><th>จำนวนเงิน (ตัวอักษร)</th><td colspan="3">' + esc(bahtText(payment.amount_satang)) + '</td></tr>' +
      '<tr><th>หมายเหตุ</th><td colspan="3">' + esc(payment.note || "—") + '</td></tr>' +
    '</tbody></table>' +
    (cancelled ? '<div class="a4-cancel-reason"><strong>เหตุผลยกเลิก:</strong> ' + esc(payment.cancel_reason || "—") + '</div>' : "") +
    '<section class="a4-signatures">' +
      '<div class="a4-signature-block"><div class="a4-signature-title">ผู้จัดทำ</div><div class="a4-signature-space"></div><div class="a4-signature-line"></div><div>(' + esc(payment.created_by_name || "") + ')</div><div>วันที่ ................................</div></div>' +
      '<div class="a4-signature-block"><div class="a4-signature-title">ผู้มีอำนาจลงนาม</div><div class="a4-signature-space"></div><div class="a4-signature-line"></div><div>(' + esc(settings.signerName || "") + ')</div><div>' + esc(settings.signerTitle || "") + '</div><div>วันที่ ................................</div></div>' +
    '</section>' +
    '<div class="a4-footer">เอกสารที่จัดทำผ่านระบบ TNBJO</div>' +
    '</article>';
}

async function bootPrint(id, paper) {
  document.body.classList.add("print-mode", paper === "A4" ? "print-paper-a4" : "print-paper-80mm");
  app.innerHTML = '<div class="loading">กำลังจัดเตรียมเอกสารสำหรับพิมพ์</div>';
  try {
    const [result, settingResult] = await Promise.all([
      api("/api/payments/" + encodeURIComponent(id)),
      api("/api/settings"),
    ]);
    const payment = result.payment;
    const settings = settingResult.settings;
    if (!settings.organizationName) throw new Error("กรุณากำหนดชื่อหน่วยงานในหน้าตั้งค่าก่อนพิมพ์");
    await api("/api/prints", { method: "POST", body: JSON.stringify({ documentId: id, paperSize: paper }) });
    document.title = payment.document_no + " - TNBJO";
    app.innerHTML = '<div class="no-print" style="padding:12px;text-align:center;background:#f2f5f8;color:#3b4f65">กำลังเปิดหน้าพิมพ์จริง · เลือกกระดาษ ' + esc(paper) + ' ในหน้าพิมพ์ของ Android Chrome</div>' +
      paymentDocumentHtml(payment, settings, paper);
    const garudaImage = $(".garuda");
    if (garudaImage) {
      await new Promise((resolve) => {
        if (garudaImage.complete) resolve();
        else { garudaImage.onload = resolve; garudaImage.onerror = resolve; }
      });
    }
    if (document.fonts?.ready) await document.fonts.ready;
    window.addEventListener("afterprint", () => {
      const message = document.createElement("div");
      message.className = "no-print";
      message.style.cssText = "padding:12px;text-align:center;color:#53657a";
      message.textContent = "กลับไปยังแท็บ TNBJO เพื่อทำรายการต่อ";
      document.body.appendChild(message);
    }, { once: true });
    setTimeout(() => window.print(), 500);
  } catch (error) {
    app.innerHTML = '<div style="padding:24px;font-family:sans-serif"><h2>ไม่สามารถพิมพ์เอกสารได้</h2><p>' + esc(error.message) + '</p><button onclick="window.close()">ปิดหน้าต่าง</button></div>';
  }
}

async function bootTestPrint() {
  document.body.classList.add("print-mode");
  document.title = "ทดสอบเครื่องพิมพ์ - TNBJO";
  app.innerHTML = `
    <div class="no-print" style="padding:12px;text-align:center;background:#f2f5f8;color:#3b4f65">หน้าทดสอบนี้จะเรียกหน้าพิมพ์จริงของเบราว์เซอร์</div>
    <article class="receipt-document" style="padding-top:4mm">
      <div class="print-center" style="font-size:18pt;font-weight:700">TNBJO</div>
      <div class="print-center" style="font-size:16pt;font-weight:700">ทดสอบเครื่องพิมพ์</div>
      <div class="print-rule"></div>
      <div>เครื่องพิมพ์: JP80</div>
      <div>ทดสอบตัวอักษรภาษาไทย</div>
      <div>ความกว้างการพิมพ์ 72 มม.</div>
      <div>คำสั่งพิมพ์ผ่านหน้าพิมพ์ของเบราว์เซอร์</div>
      <div class="print-rule"></div>
      <div class="print-center">สิ้นสุดหน้าทดสอบ</div>
    </article>`;
  if (document.fonts?.ready) await document.fonts.ready;
  setTimeout(() => window.print(), 500);
}

async function init() {
  const params = new URLSearchParams(location.search);
  if (params.has("print")) {
    await bootPrint(params.get("print"), params.get("paper") === "A4" ? "A4" : "80mm");
    return;
  }
  if (params.has("testPrint")) {
    await bootTestPrint();
    return;
  }
  try {
    const setup = await api("/api/setup/status");
    if (!setup.initialized) {
      renderSetup();
      return;
    }
    try {
      const me = await api("/api/auth/me");
      state.user = me.user;
      renderShell();
      await renderPage();
    } catch {
      renderLogin();
    }
  } catch (error) {
    app.innerHTML = '<div class="boot-screen"><div class="brand-mark"><i class="fa-solid fa-landmark"></i></div><div class="boot-title">TNBJO</div><div class="notice danger">' + esc(error.message) + '</div><button class="button button-primary" onclick="location.reload()">ลองใหม่</button></div>';
  }
}

document.addEventListener("click", handleClick);
document.addEventListener("submit", handleSubmit);
window.addEventListener("hashchange", () => {
  if (state.user) renderPage();
});
init();
