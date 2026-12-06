let roster = [],
  activeSubject = null,
  activeSession = null;

const ATTENDANCE_THRESHOLD = 75; // change if your college uses a different limit

document.addEventListener("DOMContentLoaded", async () => {
  const profile = await requireRole(["faculty"]);
  if (!profile) return;
  const msg = document.getElementById("facultyMessage");
  const reportMsg = document.getElementById("reportMessage");

  const { data: subjects, error } = await supabaseClient
    .from("subjects")
    .select("id,subject_name,subject_code,class_name")
    .eq("faculty_id", profile.id)
    .order("subject_name");
  const sel = document.getElementById("subjectSelect");
  const reportSel = document.getElementById("reportSubject");
  if (error) {
    msg.className = "message";
    msg.textContent = error.message;
    return;
  }

  const subjectOptions =
    '<option value="">Select subject</option>' +
    (subjects || [])
      .map(
        (s) =>
          `<option value="${s.id}">${escapeHTML(s.subject_name)} (${escapeHTML(s.class_name)})</option>`,
      )
      .join("");
  sel.innerHTML = subjectOptions;
  reportSel.innerHTML = subjectOptions;

  document.getElementById("attendanceDate").value = new Date()
    .toISOString()
    .slice(0, 10);

  // ---------------------------------------------------------------
  // TAKE ATTENDANCE
  // ---------------------------------------------------------------
  document
    .getElementById("sessionForm")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.className = "message success";
      msg.textContent = "Loading students…";
      activeSubject = subjects.find((s) => String(s.id) === sel.value);
      if (!activeSubject) {
        msg.className = "message";
        msg.textContent = "Select a subject.";
        return;
      }
      const { data, error } = await supabaseClient
        .from("profiles")
        .select("id,full_name,roll_no")
        .eq("role", "student")
        .eq("class_name", activeSubject.class_name)
        .order("roll_no");
      if (error) {
        msg.className = "message";
        msg.textContent = error.message;
        return;
      }
      roster = data || [];
      if (!roster.length) {
        msg.className = "message";
        msg.textContent =
          "No student profiles found for " + activeSubject.class_name;
        return;
      }
      const date = document.getElementById("attendanceDate").value,
        period = Number(document.getElementById("periodNo").value);
      const { data: existing, error: findError } = await supabaseClient
        .from("attendance_sessions")
        .select("id")
        .eq("subject_id", activeSubject.id)
        .eq("attendance_date", date)
        .eq("period_no", period)
        .maybeSingle();
      if (findError) {
        msg.className = "message";
        msg.textContent = findError.message;
        return;
      }
      activeSession = existing?.id || null;
      let saved = {};
      if (activeSession) {
        const { data: r, error: re } = await supabaseClient
          .from("attendance_records")
          .select("student_id,status")
          .eq("session_id", activeSession);
        if (re) {
          msg.className = "message";
          msg.textContent = re.message;
          return;
        }
        for (const x of r) saved[x.student_id] = x.status;
      }
      document.getElementById("attendanceRows").innerHTML = roster
        .map(
          (st) =>
            `<tr data-student="${st.id}"><td>${escapeHTML(st.roll_no || "—")}</td><td>${escapeHTML(st.full_name)}</td><td><select class="status-select status"><option ${saved[st.id] !== "Absent" ? "selected" : ""} value="Present">Present</option><option ${saved[st.id] === "Absent" ? "selected" : ""} value="Absent">Absent</option></select></td></tr>`,
        )
        .join("");
      document.getElementById("attendancePanel").hidden = false;
      msg.className = "message success";
      msg.textContent = activeSession
        ? "Existing session loaded. You can update it."
        : "Student list loaded.";
    });

  document
    .getElementById("allPresent")
    .addEventListener("click", () =>
      document
        .querySelectorAll(".status")
        .forEach((x) => (x.value = "Present")),
    );

  document
    .getElementById("saveAttendance")
    .addEventListener("click", async () => {
      const date = document.getElementById("attendanceDate").value,
        period = Number(document.getElementById("periodNo").value);
      msg.className = "message success";
      msg.textContent = "Saving attendance…";
      if (!activeSession) {
        const { data, error } = await supabaseClient
          .from("attendance_sessions")
          .insert({
            subject_id: activeSubject.id,
            attendance_date: date,
            period_no: period,
            marked_by: profile.id,
          })
          .select("id")
          .single();
        if (error) {
          msg.className = "message";
          msg.textContent = error.message;
          return;
        }
        activeSession = data.id;
      }
      const records = [...document.querySelectorAll("#attendanceRows tr")].map(
        (tr) => ({
          session_id: activeSession,
          student_id: tr.dataset.student,
          status: tr.querySelector("select").value,
        }),
      );
      const { error } = await supabaseClient
        .from("attendance_records")
        .upsert(records, { onConflict: "session_id,student_id" });
      msg.textContent = error
        ? error.message
        : "Attendance saved successfully.";
      msg.className = error ? "message" : "message success";

      // Refresh the report if the same subject is currently displayed there
      if (!error && reportSel.value === String(activeSubject.id)) {
        loadReport();
      }
    });

  // ---------------------------------------------------------------
  // VIEW ATTENDANCE (report)
  // ---------------------------------------------------------------
  async function loadReport() {
    const subject = subjects.find((s) => String(s.id) === reportSel.value);
    if (!subject) {
      reportMsg.className = "message";
      reportMsg.textContent = "Select a subject.";
      return;
    }
    const from = document.getElementById("reportFrom").value;
    const to = document.getElementById("reportTo").value;
    reportMsg.className = "message success";
    reportMsg.textContent = "Loading report…";

    // 1) Students of that class
    const { data: students, error: stErr } = await supabaseClient
      .from("profiles")
      .select("id,full_name,roll_no")
      .eq("role", "student")
      .eq("class_name", subject.class_name)
      .order("roll_no");
    if (stErr) return reportFail(stErr);

    // 2) Sessions (classes conducted) for this subject
    let sessionQuery = supabaseClient
      .from("attendance_sessions")
      .select("id,attendance_date,period_no")
      .eq("subject_id", subject.id)
      .order("attendance_date", { ascending: false })
      .order("period_no", { ascending: false });
    if (from) sessionQuery = sessionQuery.gte("attendance_date", from);
    if (to) sessionQuery = sessionQuery.lte("attendance_date", to);
    const { data: sessions, error: seErr } = await sessionQuery;
    if (seErr) return reportFail(seErr);

    // 3) Attendance records for those sessions
    let records = [];
    if (sessions.length) {
      const { data, error: reErr } = await supabaseClient
        .from("attendance_records")
        .select("session_id,student_id,status")
        .in(
          "session_id",
          sessions.map((s) => s.id),
        )
        .limit(10000);
      if (reErr) return reportFail(reErr);
      records = data || [];
    }

    // ---- Student-wise summary ----
    const conducted = sessions.length;
    const attended = {};
    for (const r of records) {
      if (r.status === "Present")
        attended[r.student_id] = (attended[r.student_id] || 0) + 1;
    }

    let percentSum = 0;
    document.getElementById("reportRows").innerHTML = students.length
      ? students
          .map((st) => {
            const a = attended[st.id] || 0;
            const pct = conducted ? (a / conducted) * 100 : 0;
            percentSum += pct;
            const ok = pct >= ATTENDANCE_THRESHOLD;
            const status = conducted
              ? ok
                ? "Good"
                : "Shortage"
              : "—";
            const color = !conducted
              ? ""
              : ok
                ? "color:#15803d;font-weight:600"
                : "color:#b91c1c;font-weight:600";
            return `<tr><td>${escapeHTML(st.roll_no || "—")}</td><td>${escapeHTML(st.full_name)}</td><td>${a}</td><td>${conducted}</td><td>${conducted ? pct.toFixed(1) + "%" : "—"}</td><td style="${color}">${status}</td></tr>`;
          })
          .join("")
      : '<tr><td colspan="6" class="empty">No students found for this class.</td></tr>';

    // ---- Class-by-class history ----
    const nameById = {};
    for (const st of students) nameById[st.id] = st;
    const bySession = {};
    for (const r of records) {
      (bySession[r.session_id] ||= []).push(r);
    }
    document.getElementById("historyRows").innerHTML = sessions.length
      ? sessions
          .map((s) => {
            const recs = bySession[s.id] || [];
            const present = recs.filter((r) => r.status === "Present").length;
            const absentees = recs
              .filter((r) => r.status === "Absent")
              .map((r) => nameById[r.student_id]?.roll_no || nameById[r.student_id]?.full_name || "?")
              .sort();
            return `<tr><td>${escapeHTML(s.attendance_date)}</td><td>${s.period_no}</td><td>${present}</td><td>${absentees.length}</td><td>${absentees.length ? escapeHTML(absentees.join(", ")) : "—"}</td></tr>`;
          })
          .join("")
      : '<tr><td colspan="5" class="empty">No classes recorded for this period.</td></tr>';

    // ---- Top cards ----
    document.getElementById("repSessions").textContent = conducted;
    document.getElementById("repStudents").textContent = students.length;
    document.getElementById("repAverage").textContent =
      conducted && students.length
        ? (percentSum / students.length).toFixed(1) + "%"
        : "—";

    document.getElementById("reportResults").hidden = false;
    reportMsg.className = "message success";
    reportMsg.textContent = conducted
      ? ""
      : "No attendance has been saved for this subject yet.";
  }

  function reportFail(err) {
    console.error("Report failed:", err);
    reportMsg.className = "message";
    reportMsg.textContent = err.message;
  }

  document.getElementById("reportForm").addEventListener("submit", (e) => {
    e.preventDefault();
    loadReport();
  });
});
