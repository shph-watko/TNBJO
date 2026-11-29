const SERVICE_UUID = "49535343-fe7d-4ae5-8fa9-9fafd205e455";
const CHARACTERISTIC_UUID = "49535343-8841-43f4-a8d4-ecbe34729bb3";
const PRINT_WIDTH = 512;
const CHUNK_SIZE = 100;
const CHUNK_DELAY_MS = 15;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class JP80BlePrinter {
  constructor(onStatusChange = () => {}) {
    this.device = null;
    this.server = null;
    this.characteristic = null;
    this.status = "disconnected";
    this.lastError = null;
    this.onStatusChange = onStatusChange;
    this._disconnectHandler = null;
    this.stage = "idle";
  }

  _setStatus(status, error = null) {
    this.status = status;
    this.lastError = error ? String(error.message || error) : null;
    this.onStatusChange({ status, error: this.lastError, deviceName: this.device?.name || null });
  }

  isConnected() {
    return this.status === "connected" && Boolean(this.device?.gatt?.connected && this.characteristic);
  }

  async connect() {
    if (!globalThis.isSecureContext) {
      throw new Error("การเชื่อมต่อ Bluetooth ต้องเปิดเว็บไซต์ผ่าน HTTPS หรือ localhost");
    }
    if (!navigator.bluetooth?.requestDevice) {
      throw new Error("เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth กรุณาใช้ Chrome บน Android เวอร์ชันที่รองรับ");
    }

    this._setStatus("connecting");
    try {
      // This GATT profile is a candidate for JP80H-UB variants. It must be confirmed on the actual JP80 unit.
      this.stage = "select";
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [SERVICE_UUID],
      });
      this.device = device;
      this.stage = "connect";

      this._disconnectHandler = () => {
        this.server = null;
        this.characteristic = null;
        this._setStatus("disconnected", new Error("การเชื่อมต่อ Bluetooth ถูกตัด"));
      };
      device.addEventListener("gattserverdisconnected", this._disconnectHandler);

      if (!device.gatt) throw new Error("อุปกรณ์ที่เลือกไม่มี GATT interface (อาจเป็น Bluetooth Classic SPP)");
      this.server = await device.gatt.connect();
      this.stage = "service";
      const service = await this.server.getPrimaryService(SERVICE_UUID);
      this.stage = "characteristic";
      this.characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
      this.stage = "write";

      const props = this.characteristic.properties;
      if (!props.write && !props.writeWithoutResponse) {
        throw new Error("ช่องทาง Bluetooth ของเครื่องไม่มีสิทธิ์รับข้อมูลพิมพ์");
      }

      this.stage = "connected";
      this._setStatus("connected");
      return device.name || "เครื่องพิมพ์ Bluetooth";
    } catch (error) {
      try {
        if (this.device?.gatt?.connected) this.device.gatt.disconnect();
      } catch {}
      this.server = null;
      this.characteristic = null;
      this._setStatus("disconnected", error);
      throw new Error(this._friendlyError(error));
    }
  }

  _friendlyError(error) {
    const name = error?.name || "";
    const message = error?.message || String(error);
    if (name === "NotFoundError" && this.stage === "select") return "ยังไม่ได้เลือกอุปกรณ์ Bluetooth หรือยกเลิกหน้าต่างเลือกอุปกรณ์";
    if (name === "NotFoundError" && this.stage === "service") return "เชื่อมต่ออุปกรณ์ได้ แต่ไม่พบ GATT service ของโปรไฟล์ JP80H-UB เครื่องนี้อาจใช้โปรไฟล์ BLE อื่นหรือ Bluetooth Classic SPP";
    if (name === "NotFoundError" && this.stage === "characteristic") return "พบ GATT service แต่ไม่พบ writable characteristic ของโปรไฟล์ JP80H-UB";
    if (name === "SecurityError") return "เบราว์เซอร์ไม่ได้รับอนุญาตให้ใช้ Bluetooth กรุณาตรวจสอบสิทธิ์เว็บไซต์";
    if (name === "NotSupportedError") return "ไม่พบ BLE GATT service ที่โปรไฟล์ JP80H-UB ใช้ อุปกรณ์นี้อาจเป็น Bluetooth Classic SPP หรือใช้ service คนละชุด";
    if (message.includes("service") || message.includes("Service")) return "เชื่อมต่ออุปกรณ์ได้ แต่ไม่พบ GATT service ของโปรไฟล์ JP80H-UB จึงยังไม่ส่งคำสั่งพิมพ์";
    if (message.includes("characteristic") || message.includes("Characteristic")) return "พบ GATT service แต่ไม่พบช่องทางรับข้อมูลพิมพ์ที่ต้องใช้";
    return message;
  }

  async disconnect() {
    const device = this.device;
    this.server = null;
    this.characteristic = null;
    this.device = null;
    try {
      if (device?.gatt?.connected) device.gatt.disconnect();
      if (device && this._disconnectHandler) {
        device.removeEventListener("gattserverdisconnected", this._disconnectHandler);
      }
    } finally {
      this._disconnectHandler = null;
      this._setStatus("disconnected");
    }
  }

  async send(bytes) {
    if (!this.isConnected()) throw new Error("ยังไม่ได้เชื่อมต่อเครื่องพิมพ์ JP80 ผ่าน Bluetooth");
    const characteristic = this.characteristic;

    for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
      if (!this.isConnected()) throw new Error("การเชื่อมต่อ Bluetooth หลุดระหว่างส่งข้อมูลพิมพ์");
      const chunk = bytes.slice(offset, offset + CHUNK_SIZE);
      if (characteristic.properties.write && typeof characteristic.writeValueWithResponse === "function") {
        await characteristic.writeValueWithResponse(chunk);
      } else if (characteristic.properties.writeWithoutResponse && typeof characteristic.writeValueWithoutResponse === "function") {
        await characteristic.writeValueWithoutResponse(chunk);
      } else if (typeof characteristic.writeValue === "function") {
        await characteristic.writeValue(chunk);
      } else {
        throw new Error("เบราว์เซอร์ไม่มีคำสั่งเขียนข้อมูลไปยัง Bluetooth characteristic นี้");
      }
      if (offset + CHUNK_SIZE < bytes.length) await wait(CHUNK_DELAY_MS);
    }
  }

  async printCanvas(canvas, options = {}) {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("ข้อมูลพิมพ์ต้องเป็น Canvas");
    const bytes = canvasToEscPos(canvas, options);
    await this.send(bytes);
    return { bytesSent: bytes.length, deviceName: this.device?.name || "เครื่องพิมพ์ JP80" };
  }
}

function canvasToEscPos(canvas, options = {}) {
  const width = canvas.width;
  const height = canvas.height;
  if (width !== PRINT_WIDTH) throw new Error("ความกว้างภาพพิมพ์ต้องเท่ากับ 512 จุดตามข้อมูลรุ่น JP80");
  if (height < 1 || height > 60000) throw new Error("ความยาวภาพพิมพ์เกินขนาดที่รองรับ");

  const context = canvas.getContext("2d", { willReadFrequently: true });
  const rgba = context.getImageData(0, 0, width, height).data;
  const widthBytes = width / 8;
  const raster = new Uint8Array(widthBytes * height);
  const threshold = Number.isFinite(options.threshold) ? options.threshold : 165;

  for (let y = 0; y < height; y += 1) {
    for (let byteX = 0; byteX < widthBytes; byteX += 1) {
      let value = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = byteX * 8 + bit;
        const offset = (y * width + x) * 4;
        const alpha = rgba[offset + 3] / 255;
        const red = rgba[offset] * alpha + 255 * (1 - alpha);
        const green = rgba[offset + 1] * alpha + 255 * (1 - alpha);
        const blue = rgba[offset + 2] * alpha + 255 * (1 - alpha);
        const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
        if (luminance < threshold) value |= (1 << (7 - bit));
      }
      raster[y * widthBytes + byteX] = value;
    }
  }

  const xL = widthBytes & 0xff;
  const xH = (widthBytes >> 8) & 0xff;
  const yL = height & 0xff;
  const yH = (height >> 8) & 0xff;
  const header = new Uint8Array([27, 64, 29, 118, 48, 0, xL, xH, yL, yH]);
  const feed = new Uint8Array([27, 100, 3]);
  const cut = options.cut === false ? new Uint8Array() : new Uint8Array([29, 86, 65, 0]);
  const output = new Uint8Array(header.length + raster.length + feed.length + cut.length);
  let cursor = 0;
  output.set(header, cursor); cursor += header.length;
  output.set(raster, cursor); cursor += raster.length;
  output.set(feed, cursor); cursor += feed.length;
  output.set(cut, cursor);
  return output;
}

function thaiMoneyText(satangValue) {
  const satang = Number(satangValue || 0);
  const baht = Math.floor(satang / 100);
  const coins = satang % 100;
  const digit = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
  const place = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
  const belowMillion = (n, forceEd = false) => {
    const str = String(Math.floor(n));
    let result = "";
    for (let i = 0; i < str.length; i += 1) {
      const d = Number(str[i]);
      const p = str.length - i - 1;
      if (d === 0) continue;
      if (p === 1) result += d === 1 ? "สิบ" : d === 2 ? "ยี่สิบ" : digit[d] + "สิบ";
      else if (p === 0) result += d === 1 && (n > 1 || forceEd) ? "เอ็ด" : digit[d];
      else result += digit[d] + place[p];
    }
    return result;
  };
  const thaiNumber = (n, forceEd = false) => {
    if (n < 1000000) return belowMillion(n, forceEd);
    const million = Math.floor(n / 1000000);
    const remain = n % 1000000;
    return thaiNumber(million) + "ล้าน" + (remain ? thaiNumber(remain, true) : "");
  };
  if (baht === 0 && coins === 0) return "ศูนย์บาทถ้วน";
  return (baht ? thaiNumber(baht) + "บาท" : "") + (coins ? thaiNumber(coins) + "สตางค์" : "ถ้วน");
}

function thaiDate(value) {
  if (!value) return "";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(year, month - 1, day, 5)));
}

function money(satang) {
  return new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(Number(satang || 0) / 100);
}

function fontSpec(size, bold = false) {
  return (bold ? "700 " : "400 ") + size + 'px "TH Sarabun PSK", "TH Sarabun New", "Sarabun", sans-serif';
}

function splitThaiLines(context, text, maxWidth) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return [];
  let tokens;
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("th", { granularity: "word" });
    tokens = Array.from(segmenter.segment(value), (item) => item.segment);
  } else {
    tokens = Array.from(value);
  }
  const lines = [];
  let line = "";
  for (const token of tokens) {
    const candidate = line + token;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line.trimEnd());
      line = token.trimStart();
      if (context.measureText(line).width > maxWidth) {
        const chars = Array.from(line);
        line = "";
        for (const char of chars) {
          if (line && context.measureText(line + char).width > maxWidth) {
            lines.push(line);
            line = char;
          } else line += char;
        }
      }
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

async function getGarudaImage() {
  const response = await fetch("/api/branding/garuda", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("ไม่สามารถโหลดไฟล์ตราครุฑจากระบบได้");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function buildPaymentCanvas(payment, settings) {
  if (document.fonts?.ready) await document.fonts.ready;
  const garuda = settings.garudaEnabled ? await getGarudaImage() : null;
  const canvas = document.createElement("canvas");
  canvas.width = PRINT_WIDTH;
  const context = canvas.getContext("2d");
  const maxWidth = 476;
  const blocks = [];

  if (garuda) {
    const ratio = garuda.naturalWidth / Math.max(1, garuda.naturalHeight);
    const imageWidth = Math.min(120, 120 * ratio);
    const imageHeight = imageWidth / ratio;
    blocks.push({ type: "image", image: garuda, width: imageWidth, height: imageHeight, gapAfter: 8 });
  }

  const addText = (text, size = 25, bold = false, align = "left", gapAfter = 5) => {
    if (String(text ?? "").trim()) blocks.push({ type: "text", text: String(text), size, bold, align, gapAfter });
  };
  const addRule = () => blocks.push({ type: "rule", gapAfter: 8 });

  addText(settings.organizationName, 34, true, "center", 1);
  addText(settings.organizationUnit, 25, false, "center", 1);
  addText(settings.organizationAddress, 22, false, "center", 8);
  addText("ใบสั่งจ่ายเงิน", 36, true, "center", 8);
  if (payment.status === "cancelled") addText("ยกเลิกเอกสาร", 38, true, "center", 8);
  addRule();
  addText("เลขที่เอกสาร: " + payment.document_no, 25, true);
  addText("วันที่: " + thaiDate(payment.document_date), 24);
  addRule();
  addText("ผู้รับเงิน", 24, true, "left", 0);
  addText(payment.payee_name, 28, true, "left", 4);
  if (payment.payee_tax_id) addText("เลขประจำตัวผู้เสียภาษี: " + payment.payee_tax_id, 22);
  addText("รายละเอียด / วัตถุประสงค์", 24, true, "left", 0);
  addText(payment.purpose, 24, false, "left", 5);
  if (payment.source_document_no) addText("เอกสารอ้างอิง: " + payment.source_document_no, 22);
  if (payment.budget_code) addText("รหัสงบประมาณ: " + payment.budget_code, 22);
  addRule();
  addText("จำนวนเงิน", 26, true, "center", 0);
  addText(money(payment.amount_satang) + " บาท", 34, true, "center", 0);
  addText("(" + thaiMoneyText(payment.amount_satang) + ")", 24, true, "center", 5);
  addText("วิธีการจ่าย: " + ({ cheque: "เช็ค", transfer: "โอนเงิน", cash: "เงินสด" })[payment.payment_method], 22);
  if (payment.note) addText("หมายเหตุ: " + payment.note, 22);
  if (payment.status === "cancelled" && payment.cancel_reason) addText("เหตุผลยกเลิก: " + payment.cancel_reason, 22, true);
  addRule();
  addText("ผู้จัดทำ", 23, true, "center", 0);
  addText("................................................", 24, false, "center", 0);
  addText(payment.created_by_name || "", 22, false, "center", 10);
  addText("ผู้มีอำนาจลงนาม", 23, true, "center", 0);
  addText("................................................", 24, false, "center", 0);
  addText(settings.signerName || "", 22, false, "center", 0);
  addText(settings.signerTitle || "", 21, false, "center", 8);
  addRule();
  addText("Powered by TNBJO", 18, false, "center", 0);

  let totalHeight = 18;
  for (const block of blocks) {
    if (block.type === "text") {
      context.font = fontSpec(block.size, block.bold);
      block.lines = splitThaiLines(context, block.text, maxWidth);
      block.lineHeight = Math.ceil(block.size * 1.18);
      block.height = block.lines.length * block.lineHeight + block.gapAfter;
    } else if (block.type === "image") {
      block.height = block.height + block.gapAfter;
    } else {
      block.height = 16 + block.gapAfter;
    }
    totalHeight += block.height;
  }
  canvas.height = Math.max(100, totalHeight + 18);

  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  context.textBaseline = "top";
  let y = 18;
  for (const block of blocks) {
    if (block.type === "image") {
      const x = (PRINT_WIDTH - block.width) / 2;
      context.drawImage(block.image, x, y, block.width, block.height - block.gapAfter);
    } else if (block.type === "rule") {
      context.strokeStyle = "#111";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(18, y + 5);
      context.lineTo(PRINT_WIDTH - 18, y + 5);
      context.stroke();
    } else {
      context.font = fontSpec(block.size, block.bold);
      context.textAlign = block.align;
      const x = block.align === "center" ? PRINT_WIDTH / 2 : block.align === "right" ? PRINT_WIDTH - 18 : 18;
      for (const line of block.lines) {
        context.fillText(line, x, y, maxWidth);
        y += block.lineHeight;
      }
    }
    y += block.gapAfter;
  }
  return canvas;
}

export function buildTestCanvas() {
  if (document.fonts?.status === "loaded") {
    // Font loading is already complete.
  }
  const canvas = document.createElement("canvas");
  canvas.width = PRINT_WIDTH;
  canvas.height = 330;
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  context.textAlign = "center";
  context.textBaseline = "top";
  context.font = fontSpec(42, true);
  context.fillText("TNBJO", PRINT_WIDTH / 2, 18);
  context.font = fontSpec(34, true);
  context.fillText("ทดสอบเครื่องพิมพ์ JP80", PRINT_WIDTH / 2, 75, PRINT_WIDTH - 30);
  context.font = fontSpec(25, false);
  context.fillText("Bluetooth BLE / ESC-POS", PRINT_WIDTH / 2, 130);
  context.fillText("512 dots / 72 mm", PRINT_WIDTH / 2, 174);
  context.fillText("ทดสอบการพิมพ์ภาษาไทย", PRINT_WIDTH / 2, 218);
  context.beginPath();
  context.moveTo(18, 270);
  context.lineTo(PRINT_WIDTH - 18, 270);
  context.strokeStyle = "#000";
  context.stroke();
  context.fillText("สิ้นสุดหน้าทดสอบ", PRINT_WIDTH / 2, 285);
  return canvas;
}
