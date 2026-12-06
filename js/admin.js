(() => {

// ---- visible error banner (so problems are never hidden at the bottom of the page) ----
function showBanner(text) {
  let b = document.getElementById("errorBanner");
  if (!b) {
    b = document.createElement("div");
    b.id = "errorBanner";
    b.style.cssText =
      "background:#fee2e2;color:#991b1b;padding:12px 16px;border-radius:10px;margin-bottom:16px;font-weight:600;word-break:break-word";
    const m = document.querySelector(".main-content");
    if (m) m.insertBefore(b, m.firstChild);
  }
  b.textContent = text;
}
function hideBanner() {
  const b = document.getElementById("errorBanner");
  if (b) b.remove();
}
window.addEventListener("error", (e) => showBanner("Script error: " + e.message));
window.addEventListener("unhandledrejection", (e) =>
  showBanner("Error: " + (e.reason?.message || e.reason)),
);

const ATTENDANCE_THRESHOLD = 75; // change if your college uses a different limit

// Cached data from the database (filled by load())
const state = { students: [], faculty: [], subjects: [], sessions: [], records: [] };

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------
function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pctColor(p) {
  return p >= ATTENDANCE_THRESHOLD ? "#16a34a" : p >= 60 ? "#d97706" : "#dc2626";
}
function pctBg(p) {
  return p >= ATTENDANCE_THRESHOLD ? "#dcfce7" : p >= 60 ? "#fef3c7" : "#fee2e2";
}
function fmt(p) {
  return p == null ? "—" : p.toFixed(1) + "%";
}
function setMsg(el, text, ok) {
  el.className = ok ? "message success" : "message";
  el.textContent = text;
}

// Supabase returns max 1000 rows per request, so read in pages.
async function fetchAll(table, columns) {
  const out = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await supabaseClient
      .from(table)
      .select(columns)
      .order("id")
      .range(from, from + size - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < size) break;
  }
  return out;
}

// Creates the Auth login (using a temporary client so the admin stays signed in)
// and then inserts the matching profile row (allowed by the admin RLS policy).
async function createAccount({ full_name, email, password, role, roll_no = null, class_name = null }) {
  const url = supabaseClient.supabaseUrl || window.SUPABASE_URL;
  const key = supabaseClient.supabaseKey || window.SUPABASE_KEY;
  if (!url || !key) {
    return { error: "Could not read the Supabase URL/key from js/supabase.js." };
  }

  const tmp = window.supabase.createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "sca-temp-signup",
    },
  });

  const { data, error } = await tmp.auth.signUp({
    email,
    password,
    options: { data: { full_name } },
  });
  if (error) return { error: error.message };

  const user = data.user;
  if (!user || (user.identities && user.identities.length === 0)) {
    return { error: "This email is already registered in Authentication." };
  }

  const { error: pErr } = await supabaseClient
    .from("profiles")
    .insert({ id: user.id, full_name, email, role, roll_no, class_name });
  if (pErr) {
    return {
      error: `Login was created (UUID ${user.id}) but saving the profile failed: ${pErr.message}`,
    };
  }
  return { ok: true, needsConfirm: !data.session };
}

// ------------------------------------------------------------------
// Page logic
// ------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", async () => {
  const profile = await requireRole(["admin"]);
  if (!profile) return;

  const $ = (id) => document.getElementById(id);
  const subjectMsg = $("adminMessage");
  const studentMsg = $("studentMessage");
  const facultyMsg = $("facultyMessage");
  const analyticsMsg = $("analyticsMessage");

  // ---------------- load everything ----------------
  async function load() {
    const names = ["profiles", "subjects", "attendance_sessions", "attendance_records"];
    const results = await Promise.allSettled([
      fetchAll("profiles", "id,full_name,email,role,roll_no,class_name"),
      fetchAll("subjects", "id,subject_name,subject_code,class_name,faculty_id"),
      fetchAll("attendance_sessions", "id,subject_id,attendance_date,period_no"),
      fetchAll("attendance_records", "session_id,student_id,status"),
    ]);
    const failed = results
      .map((r, i) => (r.status === "rejected" ? `${names[i]}: ${r.reason?.message || r.reason}` : null))
      .filter(Boolean);
    if (failed.length) {
      console.error("Dashboard load problems:", failed);
      showBanner("Could not load: " + failed.join("  |  "));
    } else {
      hideBanner();
    }
    const val = (i) => (results[i].status === "fulfilled" ? results[i].value : []);
    const people = val(0);

    state.students = people
      .filter((p) => p.role === "student")
      .sort((a, b) => (a.roll_no || a.full_name).localeCompare(b.roll_no || b.full_name));
    state.faculty = people
      .filter((p) => p.role === "faculty")
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
    state.subjects = val(1).sort((a, b) => a.subject_name.localeCompare(b.subject_name));
    state.sessions = val(2);
    state.records = val(3);

    $("studentCount").textContent = state.students.length;
    $("facultyCount").textContent = state.faculty.length;
    $("subjectCount").textContent = state.subjects.length;
    $("sessionCount").textContent = state.sessions.length;

    renderPeople();
    renderSubjects();
    fillSelects();
    renderAnalytics();
  }

  // ---------------- tables ----------------
  function renderPeople() {
    $("studentRows").innerHTML = state.students.length
      ? state.students
          .map(
            (x) =>
              `<tr><td>${escapeHTML(x.full_name)}</td><td>${escapeHTML(x.email)}</td><td>${escapeHTML(x.roll_no || "—")}</td><td>${escapeHTML(x.class_name || "—")}</td></tr>`,
          )
          .join("")
      : '<tr><td colspan="4" class="empty">No student profiles found.</td></tr>';

    const countBy = {};
    state.subjects.forEach((s) => {
      if (s.faculty_id) countBy[s.faculty_id] = (countBy[s.faculty_id] || 0) + 1;
    });
    $("facultyRows").innerHTML = state.faculty.length
      ? state.faculty
          .map(
            (f) =>
              `<tr><td>${escapeHTML(f.full_name)}</td><td>${escapeHTML(f.email)}</td><td>${countBy[f.id] || 0}</td></tr>`,
          )
          .join("")
      : '<tr><td colspan="3" class="empty">No faculty profiles found.</td></tr>';
  }

  function renderSubjects() {
    const facName = {};
    state.faculty.forEach((f) => (facName[f.id] = f.full_name));
    $("subjectRows").innerHTML = state.subjects.length
      ? state.subjects
          .map(
            (s) =>
              `<tr><td>${escapeHTML(s.subject_code)}</td><td>${escapeHTML(s.subject_name)}</td><td>${escapeHTML(s.class_name)}</td><td>${escapeHTML(facName[s.faculty_id] || "Unassigned")}</td></tr>`,
          )
          .join("")
      : '<tr><td colspan="4" class="empty">No subjects yet.</td></tr>';
  }

  function fillSelects() {
    const fac = $("facultyId");
    const curFac = fac.value;
    fac.innerHTML =
      '<option value="">Select faculty</option>' +
      state.faculty
        .map((f) => `<option value="${f.id}">${escapeHTML(f.full_name)} (${escapeHTML(f.email)})</option>`)
        .join("");
    fac.value = curFac;

    const an = $("anSubject");
    const curSub = an.value;
    an.innerHTML =
      '<option value="">All subjects</option>' +
      state.subjects
        .map(
          (s) =>
            `<option value="${s.id}">${escapeHTML(s.subject_name)} (${escapeHTML(s.class_name)})</option>`,
        )
        .join("");
    an.value = curSub;
  }

  // ---------------- analytics ----------------
  function barRow(label, pct) {
    const color = pctColor(pct);
    return `<div class="bar-row"><span class="bar-label" title="${escapeHTML(label)}">${escapeHTML(label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.min(pct, 100)}%;background:${color}"></div><i class="bar-threshold" style="left:${ATTENDANCE_THRESHOLD}%"></i></div><span class="bar-value" style="color:${color}">${fmt(pct)}</span></div>`;
  }

  function renderAnalytics() {
    const subjectId = $("anSubject").value;
    const from = $("anFrom").value;
    const to = $("anTo").value;

    const sessions = state.sessions.filter(
      (s) =>
        (!subjectId || String(s.subject_id) === subjectId) &&
        (!from || s.attendance_date >= from) &&
        (!to || s.attendance_date <= to),
    );
    const sessionInfo = {};
    const conductedBySubject = {};
    sessions.forEach((s) => {
      sessionInfo[s.id] = s;
      conductedBySubject[s.subject_id] = (conductedBySubject[s.subject_id] || 0) + 1;
    });

    // Present counts per student+subject, and per-day totals
    const presentMap = {};
    const daily = {};
    state.records.forEach((r) => {
      const s = sessionInfo[r.session_id];
      if (!s) return;
      const d = (daily[s.attendance_date] ||= { present: 0, total: 0 });
      d.total++;
      if (r.status === "Present") {
        d.present++;
        const key = r.student_id + "|" + s.subject_id;
        presentMap[key] = (presentMap[key] || 0) + 1;
      }
    });

    const subjects = state.subjects.filter((s) => !subjectId || String(s.id) === subjectId);
    const subjAgg = {};
    const rows = state.students.map((st) => {
      let att = 0,
        cond = 0;
      const cells = {};
      subjects.forEach((sub) => {
        if (sub.class_name !== st.class_name) return;
        const c = conductedBySubject[sub.id] || 0;
        if (!c) return;
        const a = presentMap[st.id + "|" + sub.id] || 0;
        cells[sub.id] = { a, c };
        att += a;
        cond += c;
        const agg = (subjAgg[sub.id] ||= { att: 0, cond: 0 });
        agg.att += a;
        agg.cond += c;
      });
      return { st, att, cond, pct: cond ? (att / cond) * 100 : null, cells };
    });
    const tracked = rows.filter((r) => r.cond > 0);

    // ---- summary cards ----
    const totalAtt = tracked.reduce((n, r) => n + r.att, 0);
    const totalCond = tracked.reduce((n, r) => n + r.cond, 0);
    $("anOverall").textContent = totalCond ? fmt((totalAtt / totalCond) * 100) : "—";
    $("anSessions").textContent = sessions.length;
    $("anStudents").textContent = tracked.length;
    $("anBelow").textContent = tracked.filter((r) => r.pct < ATTENDANCE_THRESHOLD).length;

    if (!sessions.length) {
      setMsg(analyticsMsg, "No attendance has been recorded for the selected filters yet.", false);
    } else {
      analyticsMsg.textContent = "";
    }

    // ---- bars by subject ----
    const subjectRowsHtml = subjects
      .filter((s) => subjAgg[s.id])
      .map((s) => barRow(`${s.subject_name} (${s.class_name})`, (subjAgg[s.id].att / subjAgg[s.id].cond) * 100))
      .join("");
    $("subjectBars").innerHTML =
      (subjectRowsHtml || '<p class="empty">No data yet.</p>') +
      '<div class="legend"><span style="--c:#16a34a">75%+</span><span style="--c:#d97706">60–74%</span><span style="--c:#dc2626">Below 60%</span></div>';

    // ---- bars by student (lowest first) ----
    const studentRowsHtml = tracked
      .slice()
      .sort((a, b) => a.pct - b.pct)
      .map((r) => barRow(`${r.st.roll_no || "—"} · ${r.st.full_name}`, r.pct))
      .join("");
    $("studentBars").innerHTML = studentRowsHtml || '<p class="empty">No data yet.</p>';

    // ---- daily trend ----
    const days = Object.keys(daily).sort().slice(-30);
    $("dailyChart").innerHTML = days.length
      ? `<div class="col-chart">${days
          .map((d) => {
            const p = (daily[d].present / daily[d].total) * 100;
            return `<div class="col-item" title="${escapeHTML(d)}: ${p.toFixed(1)}% (${daily[d].present}/${daily[d].total})"><span class="col-val">${Math.round(p)}</span><div class="col-bar" style="height:${p}%;background:${pctColor(p)}"></div></div>`;
          })
          .join("")}</div><div class="col-labels">${days.map((d) => `<span>${escapeHTML(d.slice(5))}</span>`).join("")}</div>`
      : '<p class="empty">No data yet.</p>';

    // ---- matrix ----
    const matrixSubjects = subjects.filter((s) => subjAgg[s.id]);
    $("matrixHead").innerHTML = `<tr><th>Student</th>${matrixSubjects
      .map((s) => `<th title="${escapeHTML(s.subject_name)}">${escapeHTML(s.subject_code)}</th>`)
      .join("")}<th>Overall</th></tr>`;
    $("matrixBody").innerHTML = tracked.length
      ? tracked
          .map((r) => {
            const cells = matrixSubjects
              .map((s) => {
                const c = r.cells[s.id];
                if (!c) return "<td>—</td>";
                const p = (c.a / c.c) * 100;
                return `<td><span class="cell" style="display:inline-block;padding:4px 10px;background:${pctBg(p)};color:${pctColor(p)}" title="${c.a}/${c.c} classes">${p.toFixed(0)}%</span></td>`;
              })
              .join("");
            return `<tr><td>${escapeHTML(r.st.roll_no || "—")} · ${escapeHTML(r.st.full_name)}</td>${cells}<td><span class="cell" style="display:inline-block;padding:4px 10px;background:${pctBg(r.pct)};color:${pctColor(r.pct)}">${r.pct.toFixed(1)}%</span></td></tr>`;
          })
          .join("")
      : `<tr><td class="empty" colspan="${matrixSubjects.length + 2}">No attendance data yet.</td></tr>`;
  }

  // ---------------- events ----------------
  $("refreshAdmin").addEventListener("click", load);
  $("anApply").addEventListener("click", renderAnalytics);
  $("anSubject").addEventListener("change", renderAnalytics);
  $("anReset").addEventListener("click", () => {
    $("anSubject").value = "";
    $("anFrom").value = "";
    $("anTo").value = "";
    renderAnalytics();
  });

  // Add student
  $("studentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector("button[type=submit]");
    const row = {
      full_name: $("stuName").value.trim(),
      email: $("stuEmail").value.trim().toLowerCase(),
      password: $("stuPassword").value,
      roll_no: $("stuRoll").value.trim().toUpperCase(),
      class_name: $("stuClass").value.trim(),
      role: "student",
    };
    if (row.password.length < 6) return setMsg(studentMsg, "Password must be at least 6 characters.", false);
    if (state.students.some((s) => s.roll_no === row.roll_no))
      return setMsg(studentMsg, "That roll number already exists.", false);
    if ([...state.students, ...state.faculty].some((p) => p.email.toLowerCase() === row.email))
      return setMsg(studentMsg, "That email already has a profile.", false);

    btn.disabled = true;
    setMsg(studentMsg, "Creating student account…", true);
    const res = await createAccount(row);
    btn.disabled = false;
    if (res.error) return setMsg(studentMsg, res.error, false);

    setMsg(
      studentMsg,
      res.needsConfirm
        ? "Student added, but Supabase email confirmation is ON. Turn off “Confirm email” (Authentication → Sign In / Providers → Email) or the student must confirm their email before logging in."
        : "Student added successfully. They can now sign in with this email and password.",
      true,
    );
    form.reset();
    $("stuClass").value = "CSE-A";
    load();
  });

  // Add faculty
  $("facultyForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector("button[type=submit]");
    const row = {
      full_name: $("facName").value.trim(),
      email: $("facEmail").value.trim().toLowerCase(),
      password: $("facPassword").value,
      role: "faculty",
    };
    if (row.password.length < 6) return setMsg(facultyMsg, "Password must be at least 6 characters.", false);
    if ([...state.students, ...state.faculty].some((p) => p.email.toLowerCase() === row.email))
      return setMsg(facultyMsg, "That email already has a profile.", false);

    btn.disabled = true;
    setMsg(facultyMsg, "Creating faculty account…", true);
    const res = await createAccount(row);
    btn.disabled = false;
    if (res.error) return setMsg(facultyMsg, res.error, false);

    setMsg(
      facultyMsg,
      res.needsConfirm
        ? "Faculty added, but Supabase email confirmation is ON. Turn off “Confirm email” (Authentication → Sign In / Providers → Email) or the faculty member must confirm their email before logging in."
        : "Faculty added successfully. They can now sign in with this email and password.",
      true,
    );
    form.reset();
    load();
  });

  // Add subject
  $("subjectForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    setMsg(subjectMsg, "Saving…", true);

    const row = {
      subject_name: $("subjectName").value.trim(),
      subject_code: $("subjectCode").value.trim().toUpperCase(),
      class_name: $("subjectClass").value.trim(),
      faculty_id: $("facultyId").value,
    };
    const { error } = await supabaseClient.from("subjects").insert(row);
    setMsg(subjectMsg, error ? error.message : "Subject added successfully.", !error);

    if (!error) {
      e.target.reset();
      $("subjectClass").value = "CSE-A";
      load();
    }
  });

  await load();
});

})();