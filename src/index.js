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
      "SELECT COUNT(*) AS total_documents, SUM(CASE WHEN status = 'issued' THEN 1 ELSE 0 END) AS issued_documents, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_documents, COALESCE(SUM(CASE WHEN status = 'issued' AND document_date >= ? AND document_date < ? THEN amount_satang ELSE 0 END), 0) AS amount_this_month, SUM(CASE WHEN status = 'issued' AND document_date >= ? AND document_date < ? THEN 1 ELSE 0 END) AS issued_this_month FROM payment_orders"
    ).bind(monthStart, nextMonthDate, monthStart, nextMonthDate).first();
    const recent = await env.DB.prepare(
      "SELECT id, document_no, document_date, payee_name, amount_satang, payment_method, status, created_at FROM payment_orders ORDER BY created_at DESC LIMIT 8"
    ).all();
    return responseJson({ summary: stats, recent: recent.results || [] });
  }

  if (path === "/api/payments" && method === "GET") {
    const query = (url.searchParams.get("q") || "").trim().slice(0, 100);
    const escaped = query.replace(/[\\%_]/g, "\\$&");
    const search = "%" + escaped + "%";
    const result = query
      ? await env.DB.prepare(
          "SELECT id, document_no, document_date, payee_name, purpose, amount_satang, payment_method, status, created_at FROM payment_orders WHERE document_no LIKE ? ESCAPE '\\' OR payee_name LIKE ? ESCAPE '\\' OR purpose LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 100"
        ).bind(search, search, search).all()
      : await env.DB.prepare(
          "SELECT id, document_no, document_date, payee_name, purpose, amount_satang, payment_method, status, created_at FROM payment_orders ORDER BY created_at DESC LIMIT 100"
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
        "INSERT INTO payment_orders (id, document_no, document_date, payee_name, payee_tax_id, purpose, source_document_no, amount_satang, payment_method, budget_code, note, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)"
      ).bind(id, documentNo, documentDate, payeeName, payeeTaxId, purpose, sourceDocumentNo, amountSatang, paymentMethod, budgetCode, note, user.id, createdAt, createdAt),
      env.DB.prepare(
        "INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, 'payment_order.issued', 'payment_order', ?, ?, ?)"
      ).bind(crypto.randomUUID(), user.id, id, JSON.stringify({ documentNo, amountSatang, paymentMethod }), createdAt),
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
    if (file.type !== "image/png" || file.size < 100 || file.size > 2 * 1024 * 1024) {
      return errorResponse("รับเฉพาะไฟล์ PNG ขนาดไม่เกิน 2 MB");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (!pngSignature.every((byte, index) => bytes[index] === byte)) return errorResponse("ไฟล์ที่เลือกไม่ใช่ PNG ที่ถูกต้อง");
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
