document.addEventListener("DOMContentLoaded", async () => {
  const profile = await requireRole(["student"]);
  if (!profile) return;
  document.getElementById("studentName").textContent =
    "Welcome, " + profile.full_name;
  document.getElementById("studentMeta").textContent =
    [profile.roll_no, profile.class_name].filter(Boolean).join(" • ") ||
    "Your attendance summary";
  async function load() {
    const { data: subjects, error } = await supabaseClient
      .from("subjects")
      .select("id,subject_name,class_name")
      .eq("class_name", profile.class_name);
    if (error) {
      document.getElementById("subjectRows").innerHTML =
        `<tr><td colspan="5">${escapeHTML(error.message)}</td></tr>`;
      return;
    }
    let allPresent = 0,
      allTotal = 0,
      rows = [];
    for (const s of subjects || []) {
      const { data: sessions, error: se } = await supabaseClient
        .from("attendance_sessions")
        .select("id")
        .eq("subject_id", s.id);
      if (se) continue;
      const ids = (sessions || []).map((x) => x.id);
      let records = [];
      if (ids.length) {
        const { data: r } = await supabaseClient
          .from("attendance_records")
          .select("status")
          .eq("student_id", profile.id)
          .in("session_id", ids);
        records = r || [];
      }
      const total = ids.length,
        present = records.filter((r) => r.status === "Present").length,
        pct = attendancePercent(present, total);
      allPresent += present;
      allTotal += total;
      rows.push(
        `<tr><td>${escapeHTML(s.subject_name)}</td><td>${present}</td><td>${total}</td><td>${pct.toFixed(1)}%</td><td class="${pct >= 75 ? "status-good" : "status-low"}">${total === 0 ? "No data" : pct >= 75 ? "Sufficient" : "Shortage"}</td></tr>`,
      );
    }
    document.getElementById("subjectRows").innerHTML =
      rows.join("") ||
      '<tr><td colspan="5" class="empty">No subjects are assigned to your class yet.</td></tr>';
    document.getElementById("presentCount").textContent = allPresent;
    document.getElementById("totalCount").textContent = allTotal;
    document.getElementById("overallPercent").textContent =
      attendancePercent(allPresent, allTotal).toFixed(1) + "%";
  }
  document.getElementById("refreshStudent").addEventListener("click", load);
  await load();
});
