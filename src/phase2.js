const $ = (selector, root = document) => root.querySelector(selector);
let currentReportRows = [];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function money(satang) {
  return new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(Number(satang || 0) / 100);
}

function thaiDate(value) {
  if (!value) return "—";
  const [year,month,day]=String(value).slice(0,10).split("-").map(Number);
  return new Intl.DateTimeFormat("th-TH",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Bangkok"})
    .format(new Date(Date.UTC(year,month-1,day,5)));
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.method && options.method.toUpperCase() !== "GET") {
    headers.set("X-TNBJO-Request","1");
    if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type","application/json");
  }
  const response=await fetch(path,{...options,headers,credentials:"same-origin",cache:"no-store"});
  const type=response.headers.get("content-type")||"";
  const result=type.includes("application/json")?await response.json():null;
  if(!response.ok){const error=new Error(result?.error||"ไม่สามารถดำเนินการได้");error.status=response.status;throw error;}
  return result;
}

async function notify(title,text,icon="info"){
  if(window.Swal) return Swal.fire({title,text,icon,confirmButtonText:"ตกลง",confirmButtonColor:"#142a45"});
  window.alert(title+(text?"\n"+text:""));
}

function pageHeading(title,subtitle,action=""){
  return '<div class="page-heading"><div><h1>'+title+'</h1><p>'+subtitle+'</p></div>'+action+'</div>';
}
function emptyState(title,description){
  return '<div class="empty-state"><i class="fa-regular fa-folder-open"></i><strong>'+title+'</strong><p>'+description+'</p></div>';
}
function statusBadge(status){
  const map={
    pending_review:["รอตรวจสอบ","status-pending"],
    pending_approval:["รออนุมัติขั้นสุดท้าย","status-pending"],
    approved:["อนุมัติแล้ว","status-issued"],
    rejected:["ไม่อนุมัติ","status-cancelled"],
    not_required:["ไม่ต้องอนุมัติ","status-muted"],
    prepared:["จัดเตรียมแล้ว","status-pending"],
    issued:["ออกเช็คแล้ว","status-issued"],
    cleared:["เรียกเก็บแล้ว","status-issued"],
    void:["ยกเลิกเช็ค","status-cancelled"],
    waiting:["รอขั้นก่อนหน้า","status-muted"]
  };
  const [label,cls]=map[status]||[status||"—","status-muted"];
  return '<span class="status '+cls+'">'+label+'</span>';
}
function roleName(role){
  return ({admin:"ผู้ดูแลระบบ",finance:"เจ้าหน้าที่การเงิน",reviewer:"ผู้ตรวจสอบ",viewer:"ผู้ดูรายงาน"})[role]||role;
}

async function renderApprovals(root,user){
  root.innerHTML='<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังโหลดคิวอนุมัติ</div>';
  const data=await api("/api/approvals");
  const rows=data.approvals||[];
  const nextLabel=user.role==="reviewer"?"ตรวจสอบเอกสารและความครบถ้วน":"พิจารณาอนุมัติขั้นสุดท้าย";
  root.innerHTML=pageHeading("ตรวจสอบและอนุมัติ","ขั้นตอนปัจจุบัน: "+nextLabel,
    '<span class="status status-pending">'+rows.length.toLocaleString("th-TH")+' รายการรอดำเนินการ</span>')+
    '<section class="panel"><div class="panel-head"><h2>รายการรออนุมัติ</h2><span class="small muted">ผู้จัดทำไม่สามารถตรวจสอบเอกสารของตนเองในขั้นแรก</span></div>'+
    (rows.length?'<div class="data-table-wrap"><table><thead><tr><th>เลขที่ / วันที่</th><th>ผู้รับเงิน</th><th>รายละเอียด</th><th>จำนวนเงิน</th><th>ขั้นตอน</th><th>ดำเนินการ</th></tr></thead><tbody>'+
      rows.map(row=>'<tr><td><a class="doc-number" href="#/payment/'+encodeURIComponent(row.payment_id)+'">'+esc(row.document_no)+'</a><div class="small muted">'+esc(thaiDate(row.document_date))+'</div></td><td>'+esc(row.payee_name)+'</td><td>'+esc(row.purpose)+'</td><td class="text-right">'+money(row.amount_satang)+' บาท</td><td>'+esc(row.step_name)+'</td><td><div class="action-row"><button class="button button-primary button-small" data-action="approval-approve" data-id="'+esc(row.approval_id)+'"><i class="fa-solid fa-check"></i> อนุมัติ</button><button class="button button-danger button-small" data-action="approval-reject" data-id="'+esc(row.approval_id)+'"><i class="fa-solid fa-xmark"></i> ไม่อนุมัติ</button></div></td></tr>').join("")+
    '</tbody></table></div>':emptyState("ไม่มีรายการรออนุมัติ","เมื่อมีใบสั่งจ่ายถูกส่งเข้าขั้นตอนของบทบาทนี้ รายการจะแสดงที่นี่"))+
    '</section><div class="notice info" style="margin-top:16px"><i class="fa-solid fa-shield-halved"></i><div>ระบบเก็บชื่อผู้ดำเนินการ เวลา และความเห็นไว้ในประวัติการตรวจสอบ การอนุมัติในระบบเป็น workflow ภายใน ไม่ใช่หลักฐานการจ่ายเงินจริง</div></div>';
}

async function renderCheques(root){
  root.innerHTML='<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังโหลดทะเบียนเช็ค</div>';
  const data=await api("/api/cheques");
  const eligible=data.eligiblePayments||[];
  const cheques=data.cheques||[];
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  root.innerHTML=pageHeading("ทะเบียนเช็ค","ลงทะเบียนเลขที่เช็คจริงเมื่อใบสั่งจ่ายได้รับอนุมัติแล้ว")+
    '<section class="panel" style="margin-bottom:18px"><div class="panel-head"><h2><i class="fa-solid fa-money-check" style="color:var(--gold)"></i> ลงทะเบียนเช็ค</h2></div><div class="panel-body">'+
    (eligible.length?'<form id="cheque-form" class="form-grid">'+
      '<div class="field full"><label for="chequePayment">ใบสั่งจ่ายที่อนุมัติแล้ว <span class="required">*</span></label><select class="control" id="chequePayment" name="paymentId" required><option value="">เลือกเอกสาร</option>'+eligible.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.document_no)+' · '+esc(p.payee_name)+' · '+money(p.amount_satang)+' บาท</option>').join("")+'</select></div>'+
      '<div class="field"><label for="chequeNo">เลขที่เช็ค <span class="required">*</span></label><input class="control" id="chequeNo" name="chequeNo" maxlength="50" required /></div>'+
      '<div class="field"><label for="bankName">ธนาคาร <span class="required">*</span></label><input class="control" id="bankName" name="bankName" maxlength="120" placeholder="ระบุชื่อธนาคารตามหน้าเช็ค" required /></div>'+
      '<div class="field"><label for="bankBranch">สาขา</label><input class="control" id="bankBranch" name="bankBranch" maxlength="120" /></div>'+
      '<div class="field"><label for="accountName">ชื่อบัญชี</label><input class="control" id="accountName" name="accountName" maxlength="150" /></div>'+
      '<div class="field"><label for="chequeDate">วันที่หน้าเช็ค <span class="required">*</span></label><input class="control" id="chequeDate" name="chequeDate" type="date" value="'+today+'" required /></div>'+
      '<div class="field full"><div class="notice info"><i class="fa-solid fa-circle-info"></i><div>จำนวนเงินและผู้รับเงินอ้างอิงจากใบสั่งจ่ายที่อนุมัติแล้ว ระบบนี้ลงทะเบียนข้อมูลเช็ค ไม่ได้พิมพ์เช็คธนาคารหรือสร้างลายพิมพ์ MICR</div></div></div>'+
      '<div class="field full"><button class="button button-primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> บันทึกทะเบียนเช็ค</button></div>'+
    '</form>':emptyState("ยังไม่มีใบสั่งจ่ายแบบเช็คที่อนุมัติ","เมื่อเอกสารเลือกวิธีชำระเงินเป็นเช็คและผ่านการอนุมัติ จะสามารถลงทะเบียนเลขที่เช็คได้"))+
    '</div></section>'+
    '<section class="panel"><div class="panel-head"><h2>ทะเบียนเช็คทั้งหมด</h2><span class="small muted">'+cheques.length.toLocaleString("th-TH")+' รายการ</span></div>'+
    (cheques.length?'<div class="data-table-wrap"><table><thead><tr><th>เลขที่เช็ค</th><th>ธนาคาร / สาขา</th><th>เลขที่ใบสั่งจ่าย</th><th>วันที่เช็ค</th><th>จำนวนเงิน</th><th>สถานะ</th><th>ดำเนินการ</th></tr></thead><tbody>'+
     cheques.map(c=>{
       let actions="";
       if(c.status==="prepared") actions+='<button class="button button-primary button-small" data-action="cheque-issued" data-id="'+esc(c.id)+'">ออกเช็ค</button>';
       if(c.status==="issued") actions+='<button class="button button-primary button-small" data-action="cheque-cleared" data-id="'+esc(c.id)+'">เรียกเก็บแล้ว</button>';
       if(c.status==="prepared"||c.status==="issued") actions+='<button class="button button-danger button-small" data-action="cheque-void" data-id="'+esc(c.id)+'">ยกเลิก</button>';
       return '<tr><td><strong>'+esc(c.cheque_no)+'</strong></td><td>'+esc(c.bank_name)+(c.bank_branch?'<div class="small muted">'+esc(c.bank_branch)+'</div>':'')+'</td><td><a class="doc-number" href="#/payment/'+encodeURIComponent(c.payment_id)+'">'+esc(c.document_no)+'</a></td><td>'+esc(thaiDate(c.cheque_date))+'</td><td class="text-right">'+money(c.amount_satang)+' บาท</td><td>'+statusBadge(c.status)+'</td><td><div class="action-row">'+(actions||"—")+'</div></td></tr>';
     }).join("")+
    '</tbody></table></div>':emptyState("ยังไม่มีทะเบียนเช็ค","รายการเช็คที่ลงทะเบียนแล้วจะแสดงที่นี่"))+
    '</section>';
}

async function renderReports(root){
  root.innerHTML='<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังรวบรวมรายงาน</div>';
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const from=today.slice(0,7)+"-01";
  await loadReport(root,{from,to:today,method:"",approval:""});
}

async function loadReport(root,filters){
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(filters)) if(value) params.set(key,value);
  const data=await api("/api/reports/payments?"+params.toString());
  currentReportRows=data.rows||[];
  const totals=data.totals||{};
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  root.innerHTML=pageHeading("รายงานการจ่ายเงิน","สรุปใบสั่งจ่ายตามช่วงวันที่และสถานะการอนุมัติ",
    '<button class="button button-outline" data-action="report-csv" '+(currentReportRows.length?"":"disabled")+'><i class="fa-solid fa-file-csv"></i> ส่งออก CSV</button>')+
    '<section class="panel" style="margin-bottom:16px"><div class="panel-body"><form id="report-filter" class="form-grid">'+
    '<div class="field"><label for="reportFrom">ตั้งแต่วันที่</label><input class="control" type="date" id="reportFrom" name="from" value="'+esc(filters.from||"")+'" /></div>'+
    '<div class="field"><label for="reportTo">ถึงวันที่</label><input class="control" type="date" id="reportTo" name="to" value="'+esc(filters.to||today)+'" /></div>'+
    '<div class="field"><label for="reportMethod">วิธีจ่าย</label><select class="control" id="reportMethod" name="method"><option value="">ทุกวิธี</option><option value="cheque" '+(filters.method==="cheque"?"selected":"")+'>เช็ค</option><option value="transfer" '+(filters.method==="transfer"?"selected":"")+'>โอนเงิน</option><option value="cash" '+(filters.method==="cash"?"selected":"")+'>เงินสด</option></select></div>'+
    '<div class="field"><label for="reportApproval">สถานะอนุมัติ</label><select class="control" id="reportApproval" name="approval"><option value="">ทุกสถานะ</option><option value="pending_review" '+(filters.approval==="pending_review"?"selected":"")+'>รอตรวจสอบ</option><option value="pending_approval" '+(filters.approval==="pending_approval"?"selected":"")+'>รออนุมัติ</option><option value="approved" '+(filters.approval==="approved"?"selected":"")+'>อนุมัติแล้ว</option><option value="rejected" '+(filters.approval==="rejected"?"selected":"")+'>ไม่อนุมัติ</option><option value="not_required" '+(filters.approval==="not_required"?"selected":"")+'>ไม่ต้องอนุมัติ</option></select></div>'+
    '<div class="field full"><button class="button button-primary" type="submit"><i class="fa-solid fa-filter"></i> แสดงรายงาน</button></div></form></div></section>'+
    '<section class="report-summary"><div class="kpi-card"><div class="kpi-top"><span>จำนวนเอกสาร</span><i class="fa-solid fa-file-lines"></i></div><div class="kpi-value">'+Number(totals.document_count||0).toLocaleString("th-TH")+'</div></div><div class="kpi-card"><div class="kpi-top"><span>ยอดรวมใบสั่งจ่าย</span><i class="fa-solid fa-coins"></i></div><div class="kpi-value">'+money(totals.amount_satang||0)+'</div><div class="kpi-foot">บาท</div></div><div class="kpi-card"><div class="kpi-top"><span>อนุมัติแล้ว</span><i class="fa-solid fa-check-circle"></i></div><div class="kpi-value">'+Number(totals.approved_count||0).toLocaleString("th-TH")+'</div></div><div class="kpi-card"><div class="kpi-top"><span>รอดำเนินการ</span><i class="fa-solid fa-hourglass-half"></i></div><div class="kpi-value">'+Number(totals.pending_count||0).toLocaleString("th-TH")+'</div></div></section>'+
    '<section class="panel"><div class="panel-head"><h2>รายละเอียดรายการ</h2><span class="small muted">สูงสุด 2,000 รายการ</span></div>'+
    (currentReportRows.length?'<div class="data-table-wrap"><table><thead><tr><th>เลขที่ / วันที่</th><th>ผู้รับเงิน</th><th>วิธีจ่าย</th><th>จำนวนเงิน</th><th>สถานะอนุมัติ</th></tr></thead><tbody>'+
      currentReportRows.map(r=>'<tr><td><a class="doc-number" href="#/payment/'+encodeURIComponent(r.id)+'">'+esc(r.document_no)+'</a><div class="small muted">'+esc(thaiDate(r.document_date))+'</div></td><td>'+esc(r.payee_name)+'</td><td>'+({cheque:"เช็ค",transfer:"โอนเงิน",cash:"เงินสด"}[r.payment_method]||"—")+'</td><td class="text-right">'+money(r.amount_satang)+' บาท</td><td>'+statusBadge(r.approval_status)+'</td></tr>').join("")+
    '</tbody></table></div>':emptyState("ไม่พบรายการในช่วงที่เลือก","ลองเปลี่ยนช่วงวันที่หรือเงื่อนไขรายงาน"))+
    '</section>';
}

async function renderUsers(root){
  root.innerHTML='<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i>กำลังโหลดผู้ใช้งาน</div>';
  const data=await api("/api/users");
  const users=data.users||[];
  root.innerHTML=pageHeading("จัดการผู้ใช้งาน","สร้างบัญชีและกำหนดสิทธิ์ตามหน้าที่ โดยไม่เปิดเผยรหัสผ่านเดิม")+
    '<section class="panel" style="margin-bottom:18px"><div class="panel-head"><h2><i class="fa-solid fa-user-plus" style="color:var(--gold)"></i> เพิ่มผู้ใช้งาน</h2></div><div class="panel-body">'+
    '<form id="user-create-form" class="form-grid">'+
    '<div class="field"><label for="newUserName">ชื่อที่แสดง</label><input class="control" id="newUserName" name="displayName" maxlength="100" required /></div>'+
    '<div class="field"><label for="newUsername">ชื่อผู้ใช้</label><input class="control" id="newUsername" name="username" minlength="4" maxlength="40" pattern="[A-Za-z0-9._-]+" required /></div>'+
    '<div class="field"><label for="newUserPassword">รหัสผ่านเริ่มต้น (อย่างน้อย 12 ตัว)</label><input class="control" id="newUserPassword" name="password" type="password" minlength="12" maxlength="128" required /></div>'+
    '<div class="field"><label for="newUserRole">บทบาท</label><select class="control" id="newUserRole" name="role"><option value="finance">เจ้าหน้าที่การเงิน</option><option value="reviewer">ผู้ตรวจสอบ</option><option value="viewer">ผู้ดูรายงาน</option></select></div>'+
    '<div class="field full"><button class="button button-primary" type="submit"><i class="fa-solid fa-user-plus"></i> สร้างบัญชี</button></div></form>'+
    '<div class="notice info" style="margin-top:14px"><i class="fa-solid fa-lock"></i><div>รหัสผ่านจะถูกแฮชก่อนจัดเก็บ ไม่สามารถเปิดดูรหัสผ่านเดิมได้ ผู้ใช้สามารถเข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่านที่ผู้ดูแลกำหนด</div></div></div></section>'+
    '<section class="panel"><div class="panel-head"><h2>บัญชีผู้ใช้งาน</h2><span class="small muted">'+users.length.toLocaleString("th-TH")+' บัญชี</span></div>'+
    (users.length?'<div class="data-table-wrap"><table><thead><tr><th>ชื่อผู้ใช้</th><th>ชื่อที่แสดง</th><th>บทบาท</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>'+
      users.map(u=>'<tr><td><strong>'+esc(u.username)+'</strong></td><td>'+esc(u.display_name)+'</td><td><select class="control user-role-select" id="role-'+esc(u.id)+'" '+(u.role==="admin"?"disabled":"")+'><option value="finance" '+(u.role==="finance"?"selected":"")+'>การเงิน</option><option value="reviewer" '+(u.role==="reviewer"?"selected":"")+'>ผู้ตรวจสอบ</option><option value="viewer" '+(u.role==="viewer"?"selected":"")+'>ผู้ดูรายงาน</option>'+(u.role==="admin"?'<option value="admin" selected>ผู้ดูแลระบบ</option>':"")+'</select></td><td>'+(u.is_active?'<span class="status status-issued">ใช้งาน</span>':'<span class="status status-cancelled">ปิดใช้งาน</span>')+'</td><td><div class="action-row"><button class="button button-outline button-small" data-action="user-save" data-id="'+esc(u.id)+'" '+(u.role==="admin"?"disabled":"")+'>บันทึกสิทธิ์</button><button class="button button-outline button-small" data-action="user-toggle" data-id="'+esc(u.id)+'" data-active="'+(u.is_active?0:1)+'" '+(u.role==="admin"?"disabled":"")+'>'+(u.is_active?"ปิดใช้งาน":"เปิดใช้งาน")+'</button><button class="button button-gold button-small" data-action="user-reset" data-id="'+esc(u.id)+'">ตั้งรหัสผ่านใหม่</button></div></td></tr>').join("")+
    '</tbody></table></div>':emptyState("ยังไม่มีผู้ใช้งาน","บัญชีผู้ใช้ที่สร้างจะแสดงในทะเบียนนี้"))+
    '</section>';
}

function downloadReportCsv(){
  if(!currentReportRows.length) return notify("ไม่มีข้อมูลส่งออก","ไม่พบรายการในเงื่อนไขที่เลือก","warning");
  const headers=["เลขที่ใบสั่งจ่าย","วันที่","ผู้รับเงิน","รายละเอียด","วิธีจ่าย","จำนวนเงิน (บาท)","สถานะอนุมัติ","ผู้จัดทำ"];
  const rows=currentReportRows.map(r=>[
    r.document_no,r.document_date,r.payee_name,r.purpose,
    ({cheque:"เช็ค",transfer:"โอนเงิน",cash:"เงินสด"}[r.payment_method]||r.payment_method),
    (Number(r.amount_satang||0)/100).toFixed(2),
    ({pending_review:"รอตรวจสอบ",pending_approval:"รออนุมัติ",approved:"อนุมัติแล้ว",rejected:"ไม่อนุมัติ",not_required:"ไม่ต้องอนุมัติ"}[r.approval_status]||r.approval_status),
    r.created_by_name
  ]);
  const cell=(v)=>{
    const text=String(v??"");
    const safe=/^[=+@\\-\\t\\r]/.test(text)?"'"+text:text;
    return '"'+safe.replace(/"/g,'""')+'"';
  };
  const csv="\uFEFF"+[headers,...rows].map(row=>row.map(cell).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;link.download="TNBJO-payment-report-"+new Date().toISOString().slice(0,10)+".csv";
  document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
}

export async function renderPhase2Page(page,root,user){
  if(page==="approvals") return renderApprovals(root,user);
  if(page==="cheques") return renderCheques(root);
  if(page==="reports") return renderReports(root);
  if(page==="users") return renderUsers(root);
  return false;
}

export async function handlePhase2Submit(form){
  if(form.id==="cheque-form"){
    const data=Object.fromEntries(new FormData(form).entries());
    await api("/api/cheques",{method:"POST",body:JSON.stringify(data)});
    await notify("บันทึกทะเบียนเช็คแล้ว","จำนวนเงินอ้างอิงจากใบสั่งจ่ายที่อนุมัติแล้ว","success");
    location.hash="#/cheques";return true;
  }
  if(form.id==="report-filter"){
    const data=Object.fromEntries(new FormData(form).entries());
    const root=$("#page-content");
    await loadReport(root,data);return true;
  }
  if(form.id==="user-create-form"){
    const data=Object.fromEntries(new FormData(form).entries());
    await api("/api/users",{method:"POST",body:JSON.stringify(data)});
    await notify("สร้างบัญชีแล้ว","ผู้ใช้สามารถเข้าสู่ระบบด้วยชื่อและรหัสผ่านเริ่มต้นที่กำหนด","success");
    await renderUsers($("#page-content"));return true;
  }
  return false;
}

export async function handlePhase2Action(action,element){
  const id=element.dataset.id;
  if(action==="approval-approve"||action==="approval-reject"){
    const approved=action==="approval-approve";
    let comments="";
    if(approved){
      const answer=await Swal.fire({title:"ยืนยันอนุมัติ",text:"ยืนยันผลการพิจารณาเอกสารรายการนี้",icon:"question",showCancelButton:true,confirmButtonText:"อนุมัติ",cancelButtonText:"กลับ",confirmButtonColor:"#142a45"});
      if(!answer.isConfirmed)return true;
    }else{
      const answer=await Swal.fire({title:"ไม่อนุมัติเอกสาร",input:"textarea",inputLabel:"เหตุผล",inputPlaceholder:"ระบุเหตุผลตามข้อเท็จจริง",inputAttributes:{maxlength:500},showCancelButton:true,confirmButtonText:"ยืนยันไม่อนุมัติ",cancelButtonText:"กลับ",confirmButtonColor:"#a84242",inputValidator:value=>!value||value.trim().length<5?"กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร":undefined});
      if(!answer.isConfirmed)return true;comments=answer.value;
    }
    await api("/api/approvals/"+encodeURIComponent(id)+"/action",{method:"POST",body:JSON.stringify({action:approved?"approve":"reject",comments})});
    await notify(approved?"บันทึกการอนุมัติแล้ว":"บันทึกผลไม่อนุมัติแล้ว",approved?"รายการถูกส่งไปยังขั้นตอนถัดไปหรืออนุมัติครบแล้ว":"เอกสารถูกปฏิเสธและเก็บเหตุผลไว้ในประวัติ",approved?"success":"warning");
    await renderApprovals($("#page-content"),window.tnbjoUser||{role:"reviewer"});return true;
  }
  if(action==="cheque-issued"||action==="cheque-cleared"||action==="cheque-void"){
    const status=action==="cheque-issued"?"issued":action==="cheque-cleared"?"cleared":"void";
    let reason="";
    const title=status==="issued"?"ยืนยันการออกเช็ค":status==="cleared"?"ยืนยันว่าเรียกเก็บเช็คแล้ว":"ยืนยันยกเลิกเช็ค";
    if(status==="void"){
      const answer=await Swal.fire({title,input:"textarea",inputLabel:"เหตุผลการยกเลิก",inputAttributes:{maxlength:500},showCancelButton:true,confirmButtonText:"ยกเลิกเช็ค",cancelButtonText:"กลับ",confirmButtonColor:"#a84242",inputValidator:value=>!value||value.trim().length<5?"กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร":undefined});
      if(!answer.isConfirmed)return true;reason=answer.value;
    }else{
      const answer=await Swal.fire({title,text:"ระบบจะบันทึกสถานะและเวลาการดำเนินการไว้",icon:"question",showCancelButton:true,confirmButtonText:"ยืนยัน",cancelButtonText:"กลับ",confirmButtonColor:"#142a45"});
      if(!answer.isConfirmed)return true;
    }
    await api("/api/cheques/"+encodeURIComponent(id)+"/status",{method:"POST",body:JSON.stringify({status,reason})});
    await notify("ปรับปรุงสถานะเช็คแล้ว","บันทึกประวัติการเปลี่ยนสถานะแล้ว","success");
    await renderCheques($("#page-content"));return true;
  }
  if(action==="user-save"||action==="user-toggle"){
    const row=element.closest("tr");
    const roleSelect=$("#role-"+CSS.escape(id),row);
    const role=roleSelect?.value;
    const isActive=action==="user-toggle"?element.dataset.active==="1":undefined;
    const body=action==="user-toggle"?{isActive}:{role};
    await api("/api/users/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify(body)});
    await notify("บันทึกบัญชีผู้ใช้แล้ว","ปรับปรุงสิทธิ์และสถานะ พร้อมยกเลิก session เดิมแล้ว","success");
    await renderUsers($("#page-content"));return true;
  }
  if(action==="user-reset"){
    const answer=await Swal.fire({title:"ตั้งรหัสผ่านใหม่",input:"password",inputLabel:"รหัสผ่านใหม่อย่างน้อย 12 ตัวอักษร",inputAttributes:{minlength:12,maxlength:128,autocomplete:"new-password"},showCancelButton:true,confirmButtonText:"ตั้งรหัสผ่าน",cancelButtonText:"กลับ",confirmButtonColor:"#142a45",inputValidator:value=>!value||value.length<12?"รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร":undefined});
    if(!answer.isConfirmed)return true;
    await api("/api/users/"+encodeURIComponent(id)+"/password",{method:"POST",body:JSON.stringify({password:answer.value})});
    await notify("ตั้งรหัสผ่านใหม่แล้ว","session เดิมของบัญชีนี้ถูกยกเลิกทั้งหมด","success");return true;
  }
  if(action==="report-csv"){downloadReportCsv();return true;}
  return false;
}
