
const state = {
  currentUser: null,
  timer: { running: false, start: null, client: null, intervalId: null },
  data: null,
  lastInvoiceHTML: null
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function loadData() {
  fetch("./assets/dummy_data.json").then(r => r.json()).then(d => {
    state.data = d;
    persist();
    hydrateClients();
  });
}
function persist() { localStorage.setItem("tt_data", JSON.stringify(state.data)); }

function fmtH(ms) {
  const totSec = Math.floor(ms/1000);
  const h = Math.floor(totSec/3600);
  const m = Math.floor((totSec%3600)/60);
  const s = totSec%60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
function roundingMinutes(){ return state.data?.settings?.rounding_minutes ?? 6; }
function roundToMinutes(ms) {
  const mins = Math.round(ms/60000);
  const inc = roundingMinutes();
  const rounded = Math.round(mins/inc)*inc;
  return rounded * 60000;
}
function nyDateFromLocalString(s) { return new Date(s.replace(" ", "T") + ":00"); }
function fmtDateStr(isoDateStr){
  const d = new Date(isoDateStr + "T00:00:00");
  return d.toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
}
function fmtMoney(x){ return Number(x).toLocaleString('en-US', { style:'currency', currency:'USD' }); }

function show(view) {
  $("#login-view").classList.add("hidden");
  $("#timer-view").classList.add("hidden");
  $("#timesheet-view").classList.add("hidden");
  $("#approvals-view").classList.add("hidden");
  $("#invoices-view").classList.add("hidden");
  $(`#${view}-view`).classList.remove("hidden");
  if (view !== "login") $("#nav").classList.remove("hidden");
}

function login() {
  const email = $("#email").value.trim();
  const pass = $("#password").value.trim();
  const user = state.data.users.find(u => u.email === email && u.password === pass);
  if (!user) { alert("Invalid credentials"); return; }
  state.currentUser = user;
  $("#active-user").textContent = `${user.name} (${user.role})`;
  hydrateClients();
  show("timer");
}
function logout(){ state.currentUser = null; $("#nav").classList.add("hidden"); show("login"); }

function hydrateClients() {
  const sel = $("#client-select");
  const invSel = $("#invoice-client");
  const manSel = $("#man-client");
  [sel, invSel, manSel].forEach(s => s.innerHTML = "");
  state.data.clients.forEach(c => {
    const o = document.createElement("option");
    o.value = o.textContent = c.name;
    sel.appendChild(o.cloneNode(true));
    invSel.appendChild(o.cloneNode(true));
    manSel.appendChild(o.cloneNode(true));
  });
}

// Timer handlers
function startStopTimer() {
  if (!state.currentUser) return;
  const btn = $("#start-stop-btn");
  if (!state.timer.running) {
    const client = $("#client-select").value;
    state.timer.running = true;
    state.timer.client = client;
    state.timer.start = new Date();
    btn.textContent = "Stop";
    state.timer.intervalId = setInterval(() => {
      const elapsed = new Date() - state.timer.start;
      $("#timer-display").textContent = fmtH(elapsed);
    }, 500);
  } else {
    $("#stop-modal").classList.remove("hidden");
  }
}
function saveStop() {
  const note = $("#work-note").value.trim();
  if (!note) { alert("Please enter a brief description."); return; }
  $("#stop-modal").classList.add("hidden");
  const stopTime = new Date();
  clearInterval(state.timer.intervalId);
  const durationMs = stopTime - state.timer.start;
  const roundedMs = roundToMinutes(durationMs);
  const startedAt = state.timer.start;
  const stoppedAt = new Date(startedAt.getTime() + roundedMs);

  state.data.time_entries = state.data.time_entries || [];
  state.data.time_entries.push({
    user_email: state.currentUser.email,
    client_name: state.timer.client,
    started_at_local: startedAt.toISOString().slice(0,16).replace("T"," "),
    stopped_at_local: stoppedAt.toISOString().slice(0,16).replace("T"," "),
    note, status: "draft"
  });
  persist();

  state.timer = { running:false, start:null, client:null, intervalId:null };
  $("#start-stop-btn").textContent = "Start";
  $("#timer-display").textContent = "00:00:00";
  $("#work-note").value = "";
  renderTimesheet();
}
function cancelStop(){ $("#stop-modal").classList.add("hidden"); }

// Manual add time
function addManualEntry(){
  const d = $("#man-date").value;
  const st = $("#man-start").value;
  const en = $("#man-end").value;
  const client = $("#man-client").value;
  const note = $("#man-note").value.trim();
  if (!d || !st || !en || !client || !note) { alert("Please complete date, start, end, client, and description."); return; }
  const start = new Date(`${d}T${st}:00`);
  const end = new Date(`${d}T${en}:00`);
  if (end <= start) { alert("End time must be after start time."); return; }
  const roundedMs = roundToMinutes(end - start);
  const stoppedAt = new Date(start.getTime() + roundedMs);

  state.data.time_entries = state.data.time_entries || [];
  state.data.time_entries.push({
    user_email: state.currentUser.email,
    client_name: client,
    started_at_local: `${d} ${String(st).slice(0,5)}`,
    stopped_at_local: `${d} ${stoppedAt.toTimeString().slice(0,5)}`,
    note, status: "draft"
  });
  persist();
  $("#man-note").value = ""; $("#man-start").value = ""; $("#man-end").value = "";
  renderTimesheet();
}

// Timesheet with editable start/end before submit
function renderTimesheet() {
  const tbody = $("#timesheet-table tbody");
  tbody.innerHTML = "";
  const entries = (state.data.time_entries || []).filter(e => e.user_email === state.currentUser.email);
  entries.sort((a,b) => a.started_at_local.localeCompare(b.started_at_local));
  for (const e of entries) {
    const tr = document.createElement("tr");
    const st = nyDateFromLocalString(e.started_at_local);
    const en = nyDateFromLocalString(e.stopped_at_local);
    const hrs = (en - st)/3600000;
    tr.innerHTML = `
      <td>${fmtDateStr(e.started_at_local.slice(0,10))}</td>
      <td>${e.client_name}</td>
      <td>${e.started_at_local.slice(11)}</td>
      <td>${e.stopped_at_local.slice(11)}</td>
      <td>${hrs.toFixed(2)}</td>
      <td>${e.status}</td>
      <td>${e.note}</td>
      <td>${e.status==="draft" ? '<button class="sm edit secondary">Edit</button> <button class="sm del secondary">Delete</button> <button class="sm submit primary">Submit</button>' : ''}</td>
    `;
    tr.querySelector(".edit")?.addEventListener("click", () => {
      // prompt for start, end, description
      const newStart = prompt("Edit start time (HH:MM, 24h)", e.started_at_local.slice(11)) || e.started_at_local.slice(11);
      const newEnd = prompt("Edit end time (HH:MM, 24h)", e.stopped_at_local.slice(11)) || e.stopped_at_local.slice(11);
      const newNote = prompt("Edit description:", e.note) || e.note;
      const d = e.started_at_local.slice(0,10);
      // basic validation
      if (!/^[0-2]\d:[0-5]\d$/.test(newStart) || !/^[0-2]\d:[0-5]\d$/.test(newEnd)) { alert("Invalid time format."); return; }
      const sDate = new Date(`${d}T${newStart}:00`);
      const eDate = new Date(`${d}T${newEnd}:00`);
      if (eDate <= sDate) { alert("End time must be after start time."); return; }
      const roundedMs = roundToMinutes(eDate - sDate);
      const stoppedAt = new Date(sDate.getTime() + roundedMs);
      e.started_at_local = `${d} ${newStart}`;
      e.stopped_at_local = `${d} ${stoppedAt.toTimeString().slice(0,5)}`;
      e.note = newNote;
      persist(); renderTimesheet();
    });
    tr.querySelector(".del")?.addEventListener("click", () => {
      if (confirm("Delete this entry?")) {
        const i = state.data.time_entries.indexOf(e);
        state.data.time_entries.splice(i,1); persist(); renderTimesheet();
      }
    });
    tr.querySelector(".submit")?.addEventListener("click", () => {
      e.status = "submitted"; persist(); renderTimesheet();
    });
    tbody.appendChild(tr);
  }
}

// Approvals show description
function renderApprovals() {
  const tbody = $("#approvals-table tbody");
  tbody.innerHTML = "";
  const isManager = state.currentUser.role === "Manager" || state.currentUser.role === "Admin";
  const entries = (state.data.time_entries || []).filter(e => e.status === "submitted");
  entries.sort((a,b) => a.started_at_local.localeCompare(b.started_at_local));
  for (const e of entries) {
    const tr = document.createElement("tr");
    const st = nyDateFromLocalString(e.started_at_local);
    const en = nyDateFromLocalString(e.stopped_at_local);
    const hrs = (en - st)/3600000;
    const user = state.data.users.find(u=>u.email===e.user_email);
    tr.innerHTML = `
      <td>${user?.name ?? e.user_email}</td>
      <td>${fmtDateStr(e.started_at_local.slice(0,10))}</td>
      <td>${e.client_name}</td>
      <td>${hrs.toFixed(2)}</td>
      <td>${e.note}</td>
      <td>${e.status}</td>
      <td>${isManager?'<button class="sm approve primary">Approve</button>':''}</td>
    `;
    tr.querySelector(".approve")?.addEventListener("click", () => {
      e.status = "approved"; e.approved_at = new Date().toISOString(); e.approved_by = state.currentUser.email;
      persist(); renderApprovals();
    });
    tbody.appendChild(tr);
  }
}

// Helpers
function startOfWeekSunday(dt) {
  const d = new Date(dt);
  const day = d.getDay(); // 0 Sun..6 Sat
  const diffToSun = (7 - day) % 7;
  const sun = new Date(d);
  sun.setDate(d.getDate() + diffToSun);
  sun.setHours(0,0,0,0);
  return sun;
}
function lookupRate(consultantEmail, clientName) {
  const row = state.data.rates.find(r => r.consultant_email===consultantEmail && r.client_name===clientName);
  if (!row) return 0;
  return row.rate_per_hour;
}

// Invoice (remove "Hours for Day" col; add Amount)
function generateInvoice(clientName, yyyymm) {
  const [yr, mo] = yyyymm.split("-").map(x=>parseInt(x,10));
  const monthStart = new Date(yr, mo-1, 1);
  const monthEnd = new Date(yr, mo, 0);
  const entries = (state.data.time_entries || []).filter(e => {
    const st = nyDateFromLocalString(e.started_at_local);
    return e.client_name===clientName && e.status==="approved" && st>=monthStart && st<=monthEnd;
  });

  const dayMap = {};
  for (const e of entries) {
    const user = state.data.users.find(u=>u.email===e.user_email);
    const st = nyDateFromLocalString(e.started_at_local);
    const en = nyDateFromLocalString(e.stopped_at_local);
    const key = `${user.name}|${e.user_email}|${e.client_name}|${st.toISOString().slice(0,10)}`;
    const hrs = (en - st)/3600000;
    if (!dayMap[key]) dayMap[key] = {consultant_name:user.name, consultant_email:e.user_email, client_name:e.client_name, date: st.toISOString().slice(0,10), hours:0, notes:[]};
    dayMap[key].hours += hrs;
    dayMap[key].notes.push(e.note);
  }
  const dayRows = Object.values(dayMap).sort((a,b)=>{
    if (a.consultant_name < b.consultant_name) return -1;
    if (a.consultant_name > b.consultant_name) return 1;
    return a.date.localeCompare(b.date);
  });

  // Weekly totals (Sunday-ending), summing hours * rate
  const weekly = {};
  for (const r of dayRows) {
    const d = new Date(r.date+"T00:00:00");
    const weekEnd = startOfWeekSunday(d);
    const key = weekEnd.toISOString().slice(0,10);
    const rate = lookupRate(r.consultant_email, clientName);
    if (!weekly[key]) weekly[key] = {week_ending_date:key, hours:0, amount:0};
    weekly[key].hours += r.hours;
    weekly[key].amount += r.hours * rate;
  }
  const weeklyRows = Object.values(weekly).sort((a,b)=>a.week_ending_date.localeCompare(b.week_ending_date));
  const totals = weeklyRows.reduce((acc,w)=>({hours:acc.hours+w.hours, amount:acc.amount+w.amount}), {hours:0, amount:0});

  // Daily detail with Amount column (no "Hours for Day")
  const dailyRows = dayRows.map(r => {
    const rate = lookupRate(r.consultant_email, clientName);
    return {
      consultant: r.consultant_name,
      date: fmtDateStr(r.date),
      billable_hours: r.hours.toFixed(2),
      amount: fmtMoney(r.hours * rate),
      summary: Array.from(new Set(r.notes)).join(" ")
    };
  });

  const client = state.data.clients.find(c=>c.name===clientName);
  const header = `
    <h2>${client.name}</h2>
    <div class="subtle">${client.address || ""}</div>
    <div class="subtle">Terms: ${client.terms}</div>
    <div class="subtle">Invoice Month: ${yyyymm}</div>
    <hr/>
  `;
  const weeklyTable = [`<table><thead><tr><th>Week Ending</th><th>Total Billable Hours</th><th>Amount</th></tr></thead><tbody>`,
    ...weeklyRows.map(w=>`<tr><td>${fmtDateStr(w.week_ending_date)}</td><td>${w.hours.toFixed(2)}</td><td>${fmtMoney(w.amount)}</td></tr>`),
    `<tr><th>Total</th><th>${totals.hours.toFixed(2)}</th><th>${fmtMoney(totals.amount)}</th></tr>`,
    `</tbody></table>`
  ].join("");

  const dailyTable = [`<table><thead><tr><th>Consultant</th><th>Date</th><th>Billable Hours</th><th>Amount</th><th>Summary</th></tr></thead><tbody>`,
    ...dailyRows.map(r=>`<tr><td>${r.consultant}</td><td>${r.date}</td><td>${r.billable_hours}</td><td>${r.amount}</td><td>${r.summary}</td></tr>`),
    `</tbody></table>`
  ].join("");

  const html = header + weeklyTable + dailyTable;
  $("#invoice-output").innerHTML = html;
  state.lastInvoiceHTML = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice</title><style>
    body{font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px;color:#111}
    h2{margin:0 0 4px 0}
    .subtle{color:#555}
    table{width:100%;border-collapse:collapse;margin-top:10px}
    th,td{border-bottom:1px solid #ddd;padding:8px;text-align:left;vertical-align:top}
    th{background:#f5f5f5}
  </style></head><body>${html}</body></html>`;

  // enable buttons
  $("#dl-invoice").disabled = $("#print-invoice").disabled = false;
}

function downloadInvoice(){
  const blob = new Blob([state.lastInvoiceHTML || ""], {type:"text/html"});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = "invoice.html";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
function printInvoice(){
  const w = window.open("", "_blank");
  w.document.write(state.lastInvoiceHTML || "");
  w.document.close();
  w.focus();
  w.print();
}

function initEvents() {
  $("#login-btn").addEventListener("click", login);
  $("#logout").addEventListener("click", logout);
  $$("#nav button[data-view]").forEach(btn => btn.addEventListener("click", (e)=>{
    const v = e.target.getAttribute("data-view");
    show(v);
    if (v==="timesheet") renderTimesheet();
    if (v==="approvals") renderApprovals();
  }));
  $("#start-stop-btn").addEventListener("click", startStopTimer);
  $("#cancel-stop").addEventListener("click", cancelStop);
  $("#confirm-stop").addEventListener("click", saveStop);
  $("#man-add").addEventListener("click", addManualEntry);
  $("#gen-invoice").addEventListener("click", () => {
    const client = $("#invoice-client").value;
    const month = $("#invoice-month").value || new Date().toISOString().slice(0,7);
    generateInvoice(client, month);
  });
  $("#dl-invoice").addEventListener("click", downloadInvoice);
  $("#print-invoice").addEventListener("click", printInvoice);
}

document.addEventListener("DOMContentLoaded", ()=>{
  loadData();
  initEvents();
  show("login");
});
