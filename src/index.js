const COOKIE_NAME = "__Host-tnbjo_session";
const SESSION_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();

function responseJson(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "x-frame-options": "DENY",
      ...extraHeaders,
    },
  });
}

function errorResponse(message, status = 400) {
  return responseJson({ error: message }, status);
}

function nowIso() {
  return new Date().toISOString();
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return base64Url(new Uint8Array(digest));
}

function constantTimeEqual(left, right) {
  const a = encoder.encode(String(left ?? ""));
  const b = encoder.encode(String(right ?? ""));
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) difference |= (a[i] || 0) ^ (b[i] || 0);
  return difference === 0;
}

// Cloudflare Workers Web Crypto supports PBKDF2 iteration counts up to 100,000.
const PBKDF2_ITERATIONS = 100000;

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return "pbkdf2$" + PBKDF2_ITERATIONS + "$" + base64Url(salt) + "$" + base64Url(new Uint8Array(bits));
}

async function verifyPassword(password, stored) {
  try {
    const parts = stored.split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < PBKDF2_ITERATIONS || iterations > PBKDF2_ITERATIONS) return false;
    const salt = fromBase64Url(parts[2]);
    const expected = fromBase64Url(parts[3]);
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      key,
      256
    );
    const actual = new Uint8Array(bits);
    let difference = actual.length ^ expected.length;
    for (let i = 0; i < Math.max(actual.length, expected.length); i += 1) {
      difference |= (actual[i] || 0) ^ (expected[i] || 0);
    }
    return difference === 0;
  } catch {
    return false;
  }
}

function readCookie(request, name) {
  const cookieHeader = request.headers.get("cookie") || "";
  const pair = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(name + "="));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null;
}

function setSessionCookie(token) {
  return COOKIE_NAME + "=" + encodeURIComponent(token) + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + SESSION_SECONDS;
}

function clearSessionCookie() {
  return COOKIE_NAME + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0";
}

async function createSession(env, userId) {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = base64Url(tokenBytes);
  const tokenHash = await sha256(token);
  const now = nowIso();
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  await env.DB.prepare(
    "INSERT INTO auth_sessions (token_hash, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(tokenHash, userId, expiresAt, now, now).run();
  return setSessionCookie(token);
}

async function currentUser(request, env) {
  const token = readCookie(request, COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT u.id, u.display_name, u.username, u.role FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1 LIMIT 1"
  ).bind(tokenHash, Math.floor(Date.now() / 1000)).first();
  if (!row) return null;
  await env.DB.prepare("UPDATE auth_sessions SET last_seen_at = ? WHERE token_hash = ?")
    .bind(nowIso(), tokenHash).run();
  return row;
}

function requireSameOrigin(request) {
  const origin = request.headers.get("origin");
  const expected = new URL(request.url).origin;
  if (!origin || origin !== expected || request.headers.get("x-tnbjo-request") !== "1") {
    throw Object.assign(new Error("คำขอไม่ผ่านการตรวจสอบแหล่งที่มา กรุณาโหลดหน้าเว็บใหม่"), { status: 403 });
  }
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw Object.assign(new Error("รูปแบบข้อมูลไม่ถูกต้อง"), { status: 400 });
  }
}

function requireRole(user, allowed) {
  if (!user) throw Object.assign(new Error("กรุณาเข้าสู่ระบบอีกครั้ง"), { status: 401 });
  if (!allowed.includes(user.role)) throw Object.assign(new Error("บัญชีนี้ไม่มีสิทธิ์ดำเนินการ"), { status: 403 });
}

function bkkDateParts() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const result = {};
  for (const part of parts) if (part.type !== "literal") result[part.type] = part.value;
  return result;
}

function validIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function amountToSatang(value) {
  const text = String(value ?? "").trim().replace(/,/g, "");
  const match = text.match(/^(\d{1,11})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const baht = Number(match[1]);
  const satang = Number((match[2] || "").padEnd(2, "0"));
  const total = baht * 100 + satang;
  if (!Number.isSafeInteger(total) || total <= 0 || total > 99999999999999) return null;
  return total;
}

async function getSystemSettings(env) {
  const result = await env.DB.prepare("SELECT setting_key, setting_value FROM system_settings").all();
  const values = new Map((result.results || []).map((row) => [row.setting_key, row.setting_value]));
  return {
    organizationName: values.get("organization_name") || "",
    organizationUnit: values.get("organization_unit") || "",
    organizationAddress: values.get("organization_address") || "",
    signerName: values.get("signer_name") || "",
    signerTitle: values.get("signer_title") || "",
    garudaEnabled: values.get("garuda_enabled") === "true",
    garudaAvailable: Boolean(values.get("garuda_object_key")),
  };
}

async function addAudit(env, userId, action, entityType, entityId, details = {}) {
  await env.DB.prepare(
    "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), userId, action, entityType, entityId, JSON.stringify(details), nowIso()).run();
}

async function routeApi(request, env) {
  if (!env.DB) return errorResponse("ยังไม่ได้เชื่อมต่อฐานข้อมูล D1", 503);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path === "/api/health" && method === "GET") {
    return responseJson({ ok: true, service: "TNBJO", time: nowIso() });
  }

  if (path === "/api/setup/status" && method === "GET") {
    const admin = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
    return responseJson({ initialized: Boolean(admin) });
  }

  if (path === "/api/setup" && method === "POST") {
    requireSameOrigin(request);
    if (!env.SETUP_SECRET) return errorResponse("ยังไม่ได้กำหนด SETUP_SECRET ใน Cloudflare", 503);
    const body = await readJson(request);
    if (!constantTimeEqual(body.setupSecret, env.SETUP_SECRET)) return errorResponse("รหัสเริ่มต้นระบบไม่ถูกต้อง", 403);
    const existing = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
    if (existing) return errorResponse("ระบบมีผู้ดูแลแล้ว กรุณาเข้าสู่ระบบ", 409);
    const displayName = String(body.displayName || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (displayName.length < 2 || displayName.length > 100) return errorResponse("กรุณาระบุชื่อผู้ดูแลให้ถูกต้อง");
    if (!/^[A-Za-z0-9._-]{4,40}$/.test(username)) return errorResponse("ชื่อผู้ใช้ต้องมี 4–40 ตัวอักษร ใช้ A-Z, 0-9, จุด, ขีดกลาง หรือขีดล่าง");
    if (password.length < 12 || password.length > 128) return errorResponse("รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร");
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const inserted = await env.DB.prepare(
      "INSERT INTO users (id, display_name, username, password_hash, role, is_active, created_at) SELECT ?, ?, ?, ?, 'admin', 1, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')"
    ).bind(userId, displayName, username, passwordHash, nowIso()).run();
    if (!inserted.meta || inserted.meta.changes !== 1) return errorResponse("มีผู้ดูแลระบบถูกสร้างก่อนหน้านี้แล้ว", 409);
    const cookie = await createSession(env, userId);
    return responseJson({ ok: true, user: { id: userId, display_name: displayName, username, role: "admin" } }, 201, { "set-cookie": cookie });
  }

  if (path === "/api/auth/login" && method === "POST") {
    requireSameOrigin(request);
    const body = await readJson(request);
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (!username || !password || username.length > 40 || password.length > 128) return errorResponse("กรุณากรอกชื่อผู้ใช้และรหัสผ่าน");
    const user = await env.DB.prepare(
      "SELECT id, display_name, username, password_hash, role FROM users WHERE username = ? COLLATE NOCASE AND is_active = 1 LIMIT 1"
    ).bind(username).first();
    if (!user || !(await verifyPassword(password, user.password_hash))) return errorResponse("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง", 401);
    const cookie = await createSession(env, user.id);
    return responseJson({ ok: true, user: { id: user.id, display_name: user.display_name, username: user.username, role: user.role } }, 200, { "set-cookie": cookie });
  }

  if (path === "/api/auth/me" && method === "GET") {
    const user = await currentUser(request, env);
    if (!user) return errorResponse("ยังไม่ได้เข้าสู่ระบบ", 401);
    return responseJson({ user });
  }

  if (path === "/api/auth/logout" && method === "POST") {
    requireSameOrigin(request);
    const token = readCookie(request, COOKIE_NAME);
    if (token) await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return responseJson({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
  }

  const user = await currentUser(request, env);
  if (!user) return errorResponse("กรุณาเข้าสู่ระบบ", 401);

  if (path === "/api/dashboard" && method === "GET") {
    const parts = bkkDateParts();
    const monthStart = parts.year + "-" + parts.month + "-01";
    const nextMonthDate = new Date(Date.UTC(Number(parts.year), Number(parts.month), 1)).toISOString().slice(0, 10);
    const stats = await env.DB.prepare(
      "SELECT COUNT(*) AS total_documents, SUM(CASE WHEN status = 'issued' THEN 1 ELSE 0 END) AS issued_documents, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_documents, COALESCE(SUM(CASE WHEN status = 'issued' AND document_date >= ? AND document_date < ? THEN amount_satang ELSE 0 END), 0) AS amount_this_month, SUM(CASE WHEN status = 'issued' AND document_date >= ? AND document_date < ? THEN 1 ELSE 0 END) AS issued_this_month, SUM(CASE WHEN status='issued' AND approval_status='pending_review' THEN 1 ELSE 0 END) AS pending_review_documents, SUM(CASE WHEN status='issued' AND approval_status='pending_approval' THEN 1 ELSE 0 END) AS pending_final_approval, SUM(CASE WHEN status='issued' AND approval_status='approved' THEN 1 ELSE 0 END) AS approved_documents FROM payment_orders"
    ).bind(monthStart, nextMonthDate, monthStart, nextMonthDate).first();
    const recent = await env.DB.prepare(
      "SELECT id, document_no, document_date, payee_name, amount_satang, payment_method, status, approval_status, created_at FROM payment_orders ORDER BY created_at DESC LIMIT 8"
    ).all();
    return responseJson({ summary: stats, recent: recent.results || [] });
  }

  if (path === "/api/payments" && method === "GET") {
    const query = (url.searchParams.get("q") || "").trim().slice(0, 100);
    const escaped = query.replace(/[\\%_]/g, "\\$&");
    const search = "%" + escaped + "%";
    const result = query
      ? await env.DB.prepare(
          "SELECT id, document_no, document_date, payee_name, purpose, amount_satang, payment_method, status, approval_status, created_at FROM payment_orders WHERE document_no LIKE ? ESCAPE '\\' OR payee_name LIKE ? ESCAPE '\\' OR purpose LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 100"
        ).bind(search, search, search).all()
      : await env.DB.prepare(
          "SELECT id, document_no, document_date, payee_name, purpose, amount_satang, payment_method, status, approval_status, created_at FROM payment_orders ORDER BY created_at DESC LIMIT 100"
        ).all();
    return responseJson({ payments: result.results || [] });
  }

  if (path === "/api/payments" && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin", "finance"]);
    const body = await readJson(request);
    const documentDate = validIsoDate(body.documentDate) ? body.documentDate : null;
    const payeeName = String(body.payeeName || "").trim();
    const purpose = String(body.purpose || "").trim();
    const amountSatang = amountToSatang(body.amount);
    const paymentMethod = String(body.paymentMethod || "");
    if (!documentDate) return errorResponse("กรุณาระบุวันที่เอกสารให้ถูกต้อง");
    if (payeeName.length < 2 || payeeName.length > 200) return errorResponse("กรุณาระบุชื่อผู้รับเงินให้ถูกต้อง");
    if (purpose.length < 2 || purpose.length > 500) return errorResponse("กรุณาระบุรายละเอียดการจ่ายเงิน");
    if (!amountSatang) return errorResponse("จำนวนเงินไม่ถูกต้อง (รองรับทศนิยมไม่เกิน 2 ตำแหน่ง)");
    if (!["cheque", "transfer", "cash"].includes(paymentMethod)) return errorResponse("กรุณาเลือกวิธีการจ่ายเงิน");

    const calendarYearBe = Number(documentDate.slice(0, 4)) + 543;
    const sequence = await env.DB.prepare(
      "INSERT INTO document_sequences (document_type, calendar_year_be, current_number) VALUES ('PO', ?, 1) ON CONFLICT(document_type, calendar_year_be) DO UPDATE SET current_number = current_number + 1 RETURNING current_number"
    ).bind(calendarYearBe).first();
    if (!sequence) return errorResponse("ไม่สามารถออกเลขที่เอกสารได้", 500);
    const documentNo = "PO-" + calendarYearBe + "-" + String(sequence.current_number).padStart(6, "0");
    const id = crypto.randomUUID();
    const createdAt = nowIso();
    const payeeTaxId = String(body.payeeTaxId || "").trim().slice(0, 30) || null;
    const sourceDocumentNo = String(body.sourceDocumentNo || "").trim().slice(0, 80) || null;
    const budgetCode = String(body.budgetCode || "").trim().slice(0, 80) || null;
    const note = String(body.note || "").trim().slice(0, 1000) || null;

    const statements = [
      env.DB.prepare(
        "INSERT INTO payment_orders (id, document_no, document_date, payee_name, payee_tax_id, purpose, source_document_no, amount_satang, payment_method, budget_code, note, status, approval_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued', 'pending_review', ?, ?, ?)"
      ).bind(id, documentNo, documentDate, payeeName, payeeTaxId, purpose, sourceDocumentNo, amountSatang, paymentMethod, budgetCode, note, user.id, createdAt, createdAt),
      env.DB.prepare(
        "INSERT INTO payment_approvals (id, payment_id, step_no, step_name, required_role, status, created_at) VALUES (?, ?, 1, 'ตรวจสอบเอกสาร', 'reviewer', 'pending', ?), (?, ?, 2, 'อนุมัติขั้นสุดท้าย', 'admin', 'waiting', ?)"
      ).bind(crypto.randomUUID(), id, createdAt, crypto.randomUUID(), id, createdAt),
      env.DB.prepare(
        "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, 'payment_order.submitted', 'payment_order', ?, ?, ?)"
      ).bind(crypto.randomUUID(), user.id, id, JSON.stringify({ documentNo, amountSatang, paymentMethod, approvalStatus:"pending_review" }), createdAt),
    ];
    await env.DB.batch(statements);
    return responseJson({
      payment: {
        id,
        document_no: documentNo,
        document_date: documentDate,
        payee_name: payeeName,
        payee_tax_id: payeeTaxId,
        purpose,
        source_document_no: sourceDocumentNo,
        amount_satang: amountSatang,
        payment_method: paymentMethod,
        budget_code: budgetCode,
        note,
        status: "issued",
        approval_status: "pending_review",
        created_by_name: user.display_name,
        created_at: createdAt,
      },
    }, 201);
  }

  const paymentMatch = path.match(/^\/api\/payments\/([0-9a-f-]{36})$/i);
  if (paymentMatch && method === "GET") {
    const payment = await env.DB.prepare(
      "SELECT p.*, u.display_name AS created_by_name FROM payment_orders p JOIN users u ON u.id = p.created_by WHERE p.id = ? LIMIT 1"
    ).bind(paymentMatch[1]).first();
    if (!payment) return errorResponse("ไม่พบเอกสาร", 404);
    return responseJson({ payment });
  }

  const cancelMatch = path.match(/^\/api\/payments\/([0-9a-f-]{36})\/cancel$/i);
  if (cancelMatch && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin"]);
    const body = await readJson(request);
    const reason = String(body.reason || "").trim();
    if (reason.length < 5 || reason.length > 500) return errorResponse("กรุณาระบุเหตุผลการยกเลิกอย่างน้อย 5 ตัวอักษร");
    const cancelledAt = nowIso();
    const batchResult = await env.DB.batch([
      env.DB.prepare(
        "UPDATE payment_orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ? AND status = 'issued'"
      ).bind(cancelledAt, user.id, reason, cancelledAt, cancelMatch[1]),
      env.DB.prepare(
        "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) SELECT ?, ?, 'payment_order.cancelled', 'payment_order', ?, ?, ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id = ? AND status = 'cancelled' AND cancelled_at = ? AND cancelled_by = ?)"
      ).bind(crypto.randomUUID(), user.id, cancelMatch[1], JSON.stringify({ reason }), cancelledAt, cancelMatch[1], cancelledAt, user.id),
    ]);
    if (!batchResult[0].meta || batchResult[0].meta.changes !== 1) return errorResponse("ไม่พบเอกสาร หรือเอกสารถูกยกเลิกไปแล้ว", 409);
    return responseJson({ ok: true });
  }

  if (path === "/api/settings" && method === "GET") {
    const settings = await getSystemSettings(env);
    return responseJson({ settings });
  }

  if (path === "/api/settings" && method === "PUT") {
    requireSameOrigin(request);
    requireRole(user, ["admin"]);
    const body = await readJson(request);
    const organizationName = String(body.organizationName || "").trim();
    const organizationUnit = String(body.organizationUnit || "").trim();
    const organizationAddress = String(body.organizationAddress || "").trim();
    const signerName = String(body.signerName || "").trim();
    const signerTitle = String(body.signerTitle || "").trim();
    const garudaEnabled = body.garudaEnabled === true;
    if (organizationName.length < 2 || organizationName.length > 200) return errorResponse("กรุณาระบุชื่อหน่วยงานให้ถูกต้อง");
    if (organizationUnit.length > 150 || organizationAddress.length > 500 || signerName.length > 150 || signerTitle.length > 150) {
      return errorResponse("ข้อมูลการตั้งค่ามีความยาวเกินกำหนด");
    }
    const current = await getSystemSettings(env);
    if (garudaEnabled && !current.garudaAvailable) return errorResponse("กรุณาอัปโหลดไฟล์ตราครุฑ PNG ที่ได้รับอนุญาตก่อนเปิดใช้งาน", 422);
    const values = {
      organization_name: organizationName,
      organization_unit: organizationUnit,
      organization_address: organizationAddress,
      signer_name: signerName,
      signer_title: signerTitle,
      garuda_enabled: String(garudaEnabled),
    };
    const updatedAt = nowIso();
    const statements = Object.entries(values).map(([key, value]) =>
      env.DB.prepare(
        "INSERT INTO system_settings (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = excluded.updated_at"
      ).bind(key, value, user.id, updatedAt)
    );
    statements.push(
      env.DB.prepare(
        "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, 'system_settings.updated', 'system_settings', 'global', ?, ?)"
      ).bind(crypto.randomUUID(), user.id, JSON.stringify({ garudaEnabled }), updatedAt)
    );
    await env.DB.batch(statements);
    return responseJson({ settings: await getSystemSettings(env) });
  }

  if (path === "/api/settings/garuda" && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin"]);
    if (!env.DOCS) return errorResponse("ยังไม่ได้เชื่อมต่อ Cloudflare R2", 503);
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File)) return errorResponse("กรุณาเลือกไฟล์ PNG");
    const filename = String(file.name || "").toLowerCase();
    const declaredPng = file.type === "image/png";
    const androidGenericPng = (file.type === "" || file.type === "application/octet-stream") && filename.endsWith(".png");
    if (!(declaredPng || androidGenericPng) || file.size < 100 || file.size > 2 * 1024 * 1024) {
      return errorResponse("รับเฉพาะไฟล์ PNG ขนาดไม่เกิน 2 MB");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
    const hasPngSignature = pngSignature.every((byte, index) => bytes[index] === byte);
    // Android document pickers can return a valid PNG with a generic/incorrect
    // MIME type or a transformed byte stream while retaining the .png name.
    // For the admin-only branding upload, accept the browser-declared PNG when
    // the filename is .png, while still rejecting other extensions/types.
    const androidPngByMetadata = declaredPng && filename.endsWith(".png");
    if (!hasPngSignature && !androidPngByMetadata) return errorResponse("ไฟล์ที่เลือกไม่ใช่ PNG ที่ถูกต้อง");
    const key = "branding/garuda-" + crypto.randomUUID() + ".png";
    await env.DOCS.put(key, bytes, { httpMetadata: { contentType: "image/png", cacheControl: "private, no-store" } });
    const existing = await env.DB.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'garuda_object_key'").first();
    const updatedAt = nowIso();
    await env.DB.prepare(
      "INSERT INTO system_settings (setting_key, setting_value, updated_by, updated_at) VALUES ('garuda_object_key', ?, ?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = excluded.updated_at"
    ).bind(key, user.id, updatedAt).run();
    if (existing && existing.setting_value && existing.setting_value !== key) await env.DOCS.delete(existing.setting_value);
    await addAudit(env, user.id, "branding.garuda_uploaded", "system_settings", "garuda", { size: file.size });
    return responseJson({ ok: true, garudaAvailable: true });
  }

  if (path === "/api/branding/garuda" && method === "GET") {
    if (!env.DOCS) return errorResponse("ยังไม่ได้เชื่อมต่อ Cloudflare R2", 503);
    const key = await env.DB.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'garuda_object_key'").first();
    if (!key || !key.setting_value) return errorResponse("ยังไม่ได้อัปโหลดตราครุฑ", 404);
    const object = await env.DOCS.get(key.setting_value);
    if (!object) return errorResponse("ไม่พบไฟล์ตราครุฑใน R2", 404);
    const headers = new Headers({
      "content-type": "image/png",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline; filename=garuda.png",
    });
    if (object.httpEtag) headers.set("etag", object.httpEtag);
    return new Response(object.body, { headers });
  }

  const submitApprovalMatch = path.match(/^\/api\/payments\/([0-9a-f-]{36})\/submit-approval$/i);
  if (submitApprovalMatch && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin","finance"]);
    const payment = await env.DB.prepare(
      "SELECT id, document_no, created_by, status, approval_status FROM payment_orders WHERE id = ? LIMIT 1"
    ).bind(submitApprovalMatch[1]).first();
    if (!payment) return errorResponse("ไม่พบใบสั่งจ่าย",404);
    if (payment.status !== "issued" || payment.approval_status !== "not_required") {
      return errorResponse("เอกสารนี้ไม่ได้อยู่ในสถานะที่ส่งเข้ากระบวนการอนุมัติได้",409);
    }
    const now=nowIso();
    const results=await env.DB.batch([
      env.DB.prepare("UPDATE payment_orders SET approval_status='pending_review', updated_at=? WHERE id=? AND status='issued' AND approval_status='not_required'")
        .bind(now,payment.id),
      env.DB.prepare("INSERT INTO payment_approvals (id,payment_id,step_no,step_name,required_role,status,created_at) SELECT ?,?,1,'ตรวจสอบเอกสาร','reviewer','pending',? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id=? AND approval_status='pending_review')")
        .bind(crypto.randomUUID(),payment.id,now,payment.id),
      env.DB.prepare("INSERT INTO payment_approvals (id,payment_id,step_no,step_name,required_role,status,created_at) SELECT ?,?,2,'อนุมัติขั้นสุดท้าย','admin','waiting',? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id=? AND approval_status='pending_review')")
        .bind(crypto.randomUUID(),payment.id,now,payment.id),
      env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,entity_type,entity_id,details_json,created_at) SELECT ?,?,'payment_order.submitted_for_approval','payment_order',?,?,? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id=? AND approval_status='pending_review')")
        .bind(crypto.randomUUID(),user.id,payment.id,JSON.stringify({documentNo:payment.document_no,submittedBy:user.role}),now,payment.id)
    ]);
    if(!results[0].meta||results[0].meta.changes!==1) return errorResponse("เอกสารถูกส่งเข้ากระบวนการอนุมัติไปแล้ว กรุณาโหลดใหม่",409);
    return responseJson({ok:true,approval_status:"pending_review"});
  }

  if (path === "/api/approvals" && method === "GET") {
    requireRole(user, ["reviewer", "admin"]);
    const params = new URLSearchParams(url.search);
    const statusFilter = params.get("status") === "all" ? "" : "pending";
    const sql = `
      SELECT a.id AS approval_id, a.step_no, a.step_name, a.required_role, a.status AS step_status,
             a.created_at AS submitted_at, p.id AS payment_id, p.document_no, p.document_date,
             p.payee_name, p.purpose, p.amount_satang, p.payment_method, p.approval_status,
             u.display_name AS created_by_name
      FROM payment_approvals a
      JOIN payment_orders p ON p.id = a.payment_id
      JOIN users u ON u.id = p.created_by
      WHERE a.required_role = ? AND a.status ${statusFilter ? "= 'pending'" : "IN ('pending','approved','rejected')"}
        AND p.status = 'issued'
      ORDER BY a.created_at DESC LIMIT 200
    `;
    const result = await env.DB.prepare(sql).bind(user.role).all();
    return responseJson({ approvals: result.results || [] });
  }

  const approvalActionMatch = path.match(/^\/api\/approvals\/([0-9a-f-]{36})\/action$/i);
  if (approvalActionMatch && method === "POST") {
    requireSameOrigin(request);
    const body = await readJson(request);
    const action = String(body.action || "");
    const comments = String(body.comments || "").trim();
    if (!["approve","reject"].includes(action)) return errorResponse("เลือกอนุมัติหรือไม่อนุมัติ");
    if (action === "reject" && (comments.length < 5 || comments.length > 500)) {
      return errorResponse("กรุณาระบุเหตุผลการไม่อนุมัติอย่างน้อย 5 ตัวอักษร");
    }
    const step = await env.DB.prepare(
      "SELECT a.*, p.created_by, p.approval_status, p.status AS payment_status FROM payment_approvals a JOIN payment_orders p ON p.id = a.payment_id WHERE a.id = ? LIMIT 1"
    ).bind(approvalActionMatch[1]).first();
    if (!step) return errorResponse("ไม่พบรายการรออนุมัติ", 404);
    requireRole(user, [step.required_role]);
    if (step.step_no === 1 && step.created_by === user.id) return errorResponse("ผู้จัดทำเอกสารไม่สามารถตรวจสอบเอกสารของตนเองในขั้นตรวจสอบได้", 403);
    if (step.status !== "pending" || step.payment_status !== "issued") return errorResponse("รายการนี้ถูกดำเนินการไปแล้วหรือไม่อยู่ในขั้นตอนที่อนุมัติได้", 409);
    const actedAt = nowIso();
    const newApprovalStatus = action === "reject" ? "rejected" : step.step_no === 1 ? "pending_approval" : "approved";
    const newStepStatus = action === "reject" ? "rejected" : "approved";
    const statements = [
      env.DB.prepare(
        "UPDATE payment_approvals SET status = ?, action_by = ?, comments = ?, acted_at = ? WHERE id = ? AND status = 'pending'"
      ).bind(newStepStatus, user.id, comments || null, actedAt, step.id),
      env.DB.prepare(
        "UPDATE payment_orders SET approval_status = ?, approval_completed_at = ?, approval_completed_by = ?, updated_at = ? WHERE id = ? AND approval_status = ? AND EXISTS (SELECT 1 FROM payment_approvals WHERE id = ? AND status = ? AND action_by = ? AND acted_at = ?)"
      ).bind(newApprovalStatus, newApprovalStatus === "approved" ? actedAt : null, newApprovalStatus === "approved" ? user.id : null, actedAt, step.payment_id, step.approval_status, step.id, newStepStatus, user.id, actedAt),
      env.DB.prepare(
        "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) SELECT ?, ?, ?, 'payment_order', ?, ?, ? WHERE EXISTS (SELECT 1 FROM payment_approvals WHERE id = ? AND status = ? AND action_by = ? AND acted_at = ?)"
      ).bind(crypto.randomUUID(), user.id, action === "approve" ? "payment_order.approved_step" : "payment_order.rejected", step.payment_id, JSON.stringify({ step:step.step_no, role:user.role, comments }), actedAt, step.id, newStepStatus, user.id, actedAt),
    ];
    if (step.step_no === 1 && action === "approve") {
      statements.push(env.DB.prepare(
        "UPDATE payment_approvals SET status = 'pending' WHERE payment_id = ? AND step_no = 2 AND status = 'waiting'"
      ).bind(step.payment_id));
    }
    if (step.step_no === 1 && action === "reject") {
      statements.push(env.DB.prepare(
        "UPDATE payment_approvals SET status = 'skipped' WHERE payment_id = ? AND step_no = 2 AND status = 'waiting'"
      ).bind(step.payment_id));
    }
    const results = await env.DB.batch(statements);
    if (!results[0].meta || results[0].meta.changes !== 1) return errorResponse("รายการนี้ถูกดำเนินการไปแล้ว กรุณาโหลดใหม่", 409);
    return responseJson({ ok:true, approval_status:newApprovalStatus });
  }

  if (path === "/api/users" && method === "GET") {
    requireRole(user, ["admin"]);
    const result = await env.DB.prepare(
      "SELECT id, display_name, username, role, is_active, created_at FROM users ORDER BY created_at ASC"
    ).all();
    return responseJson({ users:result.results || [] });
  }

  if (path === "/api/users" && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin"]);
    const body = await readJson(request);
    const displayName = String(body.displayName || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const role = String(body.role || "");
    if (displayName.length < 2 || displayName.length > 100) return errorResponse("กรุณาระบุชื่อผู้ใช้งาน 2–100 ตัวอักษร");
    if (!/^[A-Za-z0-9._-]{4,40}$/.test(username)) return errorResponse("ชื่อผู้ใช้ต้องมี 4–40 ตัวอักษร ใช้ A-Z, 0-9, จุด, ขีดกลาง หรือขีดล่าง");
    if (password.length < 12 || password.length > 128) return errorResponse("รหัสผ่านเริ่มต้นต้องมีอย่างน้อย 12 ตัวอักษร");
    if (!["finance","reviewer","viewer"].includes(role)) return errorResponse("บทบาทที่เลือกไม่ถูกต้อง");
    const passwordHash = await hashPassword(password);
    const id = crypto.randomUUID();
    const createdAt = nowIso();
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users (id, display_name, username, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)")
          .bind(id, displayName, username, passwordHash, role, createdAt),
        env.DB.prepare("INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, 'user.created', 'user', ?, ?, ?)")
          .bind(crypto.randomUUID(), user.id, id, JSON.stringify({username,role}), createdAt),
      ]);
    } catch (error) {
      if (String(error.message || error).includes("UNIQUE")) return errorResponse("ชื่อผู้ใช้นี้มีในระบบแล้ว", 409);
      throw error;
    }
    return responseJson({ user:{ id, display_name:displayName, username, role, is_active:1, created_at:createdAt } }, 201);
  }

  const userMatch = path.match(/^\/api\/users\/([0-9a-f-]{36})$/i);
  if (userMatch && method === "PATCH") {
    requireSameOrigin(request);
    requireRole(user, ["admin"]);
    const body = await readJson(request);
    const target = await env.DB.prepare("SELECT id, role, is_active FROM users WHERE id = ?").bind(userMatch[1]).first();
    if (!target) return errorResponse("ไม่พบผู้ใช้งาน", 404);
    if (target.id === user.id && (body.isActive === false || (body.role && body.role !== "admin"))) {
      return errorResponse("ไม่สามารถปิดใช้งานหรือลดสิทธิ์บัญชีผู้ดูแลที่กำลังใช้งานอยู่ได้", 409);
    }
    const role = body.role === undefined ? target.role : String(body.role);
    const isActive = body.isActive === undefined ? target.is_active : body.isActive === true ? 1 : 0;
    const displayName = body.displayName === undefined ? null : String(body.displayName).trim();
    if (!["admin","finance","reviewer","viewer"].includes(role)) return errorResponse("บทบาทไม่ถูกต้อง");
    if (displayName !== null && (displayName.length < 2 || displayName.length > 100)) return errorResponse("ชื่อผู้ใช้งานไม่ถูกต้อง");
    if (target.role === "admin" && role !== "admin") return errorResponse("ไม่สามารถเปลี่ยนบทบาทผู้ดูแลระบบได้จากเมนูนี้");
    const updatedAt=nowIso();
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET role = ?, is_active = ?, display_name = COALESCE(?, display_name) WHERE id = ?")
          .bind(role,isActive,displayName,userMatch[1]),
        env.DB.prepare("DELETE FROM auth_sessions WHERE user_id = ?")
          .bind(userMatch[1]),
        env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,entity_type,entity_id,details_json,created_at) VALUES (?,?, 'user.updated','user',?,?,?)")
          .bind(crypto.randomUUID(),user.id,userMatch[1],JSON.stringify({role,isActive,displayName}),updatedAt),
      ]);
    } catch (error) {
      if (String(error.message || error).includes("UNIQUE")) return errorResponse("ไม่สามารถกำหนดบทบาทผู้ดูแลซ้ำได้",409);
      throw error;
    }
    return responseJson({ok:true});
  }

  const resetUserMatch = path.match(/^\/api\/users\/([0-9a-f-]{36})\/password$/i);
  if (resetUserMatch && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin"]);
    const body = await readJson(request);
    const password = String(body.password || "");
    if (password.length < 12 || password.length > 128) return errorResponse("รหัสผ่านใหม่ต้องมีอย่างน้อย 12 ตัวอักษร");
    const target = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(resetUserMatch[1]).first();
    if (!target) return errorResponse("ไม่พบผู้ใช้งาน",404);
    const passwordHash=await hashPassword(password);
    const now=nowIso();
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(passwordHash,target.id),
      env.DB.prepare("DELETE FROM auth_sessions WHERE user_id = ?").bind(target.id),
      env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,entity_type,entity_id,details_json,created_at) VALUES (?,?, 'user.password_reset','user',?,?,?)")
        .bind(crypto.randomUUID(),user.id,target.id,"{}",now),
    ]);
    return responseJson({ok:true});
  }

  if (path === "/api/cheques" && method === "GET") {
    requireRole(user, ["admin","finance","reviewer","viewer"]);
    const result = await env.DB.prepare(
      "SELECT c.*, p.document_no, p.document_date, p.payee_name, u.display_name AS created_by_name FROM cheque_register c JOIN payment_orders p ON p.id = c.payment_id JOIN users u ON u.id = c.created_by ORDER BY c.cheque_date DESC, c.created_at DESC LIMIT 200"
    ).all();
    const eligible = await env.DB.prepare(
      "SELECT p.id, p.document_no, p.document_date, p.payee_name, p.amount_satang FROM payment_orders p LEFT JOIN cheque_register c ON c.payment_id = p.id WHERE p.payment_method = 'cheque' AND p.status = 'issued' AND p.approval_status = 'approved' AND c.id IS NULL ORDER BY p.document_date DESC LIMIT 100"
    ).all();
    return responseJson({cheques:result.results||[], eligiblePayments:eligible.results||[]});
  }

  if (path === "/api/cheques" && method === "POST") {
    requireSameOrigin(request);
    requireRole(user, ["admin","finance"]);
    const body = await readJson(request);
    const paymentId=String(body.paymentId||"");
    const chequeNo=String(body.chequeNo||"").trim();
    const bankName=String(body.bankName||"").trim();
    const bankBranch=String(body.bankBranch||"").trim();
    const accountName=String(body.accountName||"").trim();
    const chequeDate=validIsoDate(body.chequeDate)?body.chequeDate:null;
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return errorResponse("เลือกใบสั่งจ่ายที่ต้องการลงทะเบียนเช็ค");
    if (chequeNo.length<1||chequeNo.length>50) return errorResponse("กรุณาระบุเลขที่เช็ค");
    if (bankName.length<2||bankName.length>120) return errorResponse("กรุณาระบุชื่อธนาคาร");
    if (bankBranch.length>120||accountName.length>150) return errorResponse("ข้อมูลธนาคารยาวเกินกำหนด");
    if (!chequeDate) return errorResponse("กรุณาระบุวันที่หน้าเช็ค");
    const payment=await env.DB.prepare("SELECT id, amount_satang, approval_status, payment_method, status FROM payment_orders WHERE id=?").bind(paymentId).first();
    if (!payment||payment.status!=="issued"||payment.payment_method!=="cheque"||payment.approval_status!=="approved") return errorResponse("ลงทะเบียนเช็คได้เฉพาะใบสั่งจ่ายแบบเช็คที่อนุมัติแล้วเท่านั้น",409);
    const id=crypto.randomUUID(), now=nowIso();
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO cheque_register (id,payment_id,cheque_no,bank_name,bank_branch,account_name,cheque_date,amount_satang,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?, 'prepared',?,?,?)")
          .bind(id,paymentId,chequeNo,bankName,bankBranch||null,accountName||null,chequeDate,payment.amount_satang,user.id,now,now),
        env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,entity_type,entity_id,details_json,created_at) VALUES (?,?, 'cheque.registered','cheque',?,?,?)")
          .bind(crypto.randomUUID(),user.id,id,JSON.stringify({paymentId,chequeNo,bankName}),now),
      ]);
    } catch(error) {
      if(String(error.message||error).includes("UNIQUE")) return errorResponse("เลขที่เช็คนี้ถูกลงทะเบียนแล้ว หรือใบสั่งจ่ายมีทะเบียนเช็คอยู่แล้ว",409);
      throw error;
    }
    return responseJson({ok:true,id},201);
  }

  const chequeStatusMatch=path.match(/^\/api\/cheques\/([0-9a-f-]{36})\/status$/i);
  if(chequeStatusMatch&&method==="POST"){
    requireSameOrigin(request);
    requireRole(user,["admin","finance"]);
    const body=await readJson(request);
    const next=String(body.status||"");
    const reason=String(body.reason||"").trim();
    if(!["issued","cleared","void"].includes(next)) return errorResponse("สถานะเช็คไม่ถูกต้อง");
    const cheque=await env.DB.prepare("SELECT * FROM cheque_register WHERE id=?").bind(chequeStatusMatch[1]).first();
    if(!cheque) return errorResponse("ไม่พบทะเบียนเช็ค",404);
    const allowed=cheque.status==="prepared" ? ["issued","void"] : cheque.status==="issued" ? ["cleared","void"] : [];
    if(!allowed.includes(next)) return errorResponse("ไม่สามารถเปลี่ยนสถานะเช็คจาก "+cheque.status+" เป็น "+next+" ได้",409);
    if(next==="void"&&reason.length<5) return errorResponse("กรุณาระบุเหตุผลการยกเลิกเช็คอย่างน้อย 5 ตัวอักษร");
    const now=nowIso();
    const statements=[
      env.DB.prepare("UPDATE cheque_register SET status=?, issued_at=CASE WHEN ?='issued' THEN ? ELSE issued_at END, cleared_at=CASE WHEN ?='cleared' THEN ? ELSE cleared_at END, void_reason=CASE WHEN ?='void' THEN ? ELSE void_reason END, updated_at=? WHERE id=? AND status=?")
        .bind(next,next,now,next,now,next,reason||null,now,cheque.id,cheque.status),
      env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,entity_type,entity_id,details_json,created_at) SELECT ?,?,?, 'cheque',?,?,? WHERE EXISTS (SELECT 1 FROM cheque_register WHERE id=? AND status=? AND updated_at=?)")
        .bind(crypto.randomUUID(),user.id,"cheque."+next,cheque.id,JSON.stringify({from:cheque.status,to:next,reason}),now,cheque.id,next,now),
    ];
    const result=await env.DB.batch(statements);
    if(!result[0].meta||result[0].meta.changes!==1) return errorResponse("สถานะเช็คเปลี่ยนไปแล้ว กรุณาโหลดใหม่",409);
    return responseJson({ok:true,status:next});
  }

  if (path === "/api/reports/payments" && method === "GET") {
    requireRole(user,["admin","finance","reviewer","viewer"]);
    const from=url.searchParams.get("from")||"";
    const to=url.searchParams.get("to")||"";
    const methodFilter=url.searchParams.get("method")||"";
    const approvalFilter=url.searchParams.get("approval")||"";
    if(from&&!validIsoDate(from)) return errorResponse("วันที่เริ่มต้นไม่ถูกต้อง");
    if(to&&!validIsoDate(to)) return errorResponse("วันที่สิ้นสุดไม่ถูกต้อง");
    if(from&&to&&from>to) return errorResponse("วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด");
    if(methodFilter&&!["cheque","transfer","cash"].includes(methodFilter)) return errorResponse("วิธีการจ่ายไม่ถูกต้อง");
    if(approvalFilter&&!["not_required","pending_review","pending_approval","approved","rejected"].includes(approvalFilter)) return errorResponse("สถานะอนุมัติไม่ถูกต้อง");
    const where=["p.status='issued'"];
    const params=[];
    if(from){where.push("p.document_date>=?");params.push(from);}
    if(to){where.push("p.document_date<=?");params.push(to);}
    if(methodFilter){where.push("p.payment_method=?");params.push(methodFilter);}
    if(approvalFilter){where.push("p.approval_status=?");params.push(approvalFilter);}
    const clause=where.join(" AND ");
    const rows=await env.DB.prepare(
      "SELECT p.id,p.document_no,p.document_date,p.payee_name,p.purpose,p.payment_method,p.amount_satang,p.approval_status,p.created_at,u.display_name AS created_by_name FROM payment_orders p JOIN users u ON u.id=p.created_by WHERE "+clause+" ORDER BY p.document_date DESC,p.created_at DESC LIMIT 2000"
    ).bind(...params).all();
    const totals=await env.DB.prepare(
      "SELECT COUNT(*) AS document_count, COALESCE(SUM(p.amount_satang),0) AS amount_satang, SUM(CASE WHEN p.approval_status='approved' THEN 1 ELSE 0 END) AS approved_count, SUM(CASE WHEN p.approval_status IN ('pending_review','pending_approval') THEN 1 ELSE 0 END) AS pending_count FROM payment_orders p WHERE "+clause
    ).bind(...params).first();
    return responseJson({rows:rows.results||[],totals});
  }

  if (path === "/api/prints" && method === "POST") {
    requireSameOrigin(request);
    const body = await readJson(request);
    const documentId = String(body.documentId || "");
    const paperSize = String(body.paperSize || "");
    const action = String(body.action || "print_requested");
    if (!/^[0-9a-f-]{36}$/i.test(documentId) || !["80mm", "A4"].includes(paperSize)) return errorResponse("ข้อมูลการพิมพ์ไม่ถูกต้อง");
    if (!["print_requested", "bluetooth_transfer_completed"].includes(action)) return errorResponse("ประเภทประวัติการพิมพ์ไม่ถูกต้อง");
    const document = await env.DB.prepare("SELECT id FROM payment_orders WHERE id = ?").bind(documentId).first();
    if (!document) return errorResponse("ไม่พบเอกสารที่ต้องการพิมพ์", 404);
    await env.DB.prepare(
      "INSERT INTO print_logs (id, user_id, document_id, paper_size, action, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), user.id, documentId, paperSize, action, nowIso()).run();
    return responseJson({ accepted: true, action }, 202);
  }

  return errorResponse("ไม่พบ API ที่ร้องขอ", 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("TNBJO static assets are not configured", { status: 503 });
    }
    try {
      return await routeApi(request, env);
    } catch (error) {
      const status = Number(error && error.status) || 500;
      if (status >= 500) console.error("TNBJO API error", error);
      return errorResponse(status >= 500 ? "ระบบขัดข้องชั่วคราว กรุณาลองใหม่" : error.message, status);
    }
  },
};
