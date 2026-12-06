// auth.js - login, role protection and logout for Smart Attendance.
// Needs js/supabase.js to be loaded first (it must create `supabaseClient`).

const ROLE_PAGES = {
  admin: "admin.html",
  faculty: "faculty.html",
  student: "student.html",
};

async function fetchMyProfile(userId) {
  return supabaseClient
    .from("profiles")
    .select("id,full_name,email,role,roll_no,class_name")
    .eq("id", userId)
    .maybeSingle();
}

// Call at the top of every dashboard page:  const profile = await requireRole(["admin"]);
// Returns the profile if the signed-in user has one of the roles, otherwise redirects.
async function requireRole(roles) {
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();

  if (!session) {
    window.location.replace("index.html");
    return null;
  }

  const { data: profile, error } = await fetchMyProfile(session.user.id);
  if (error || !profile) {
    console.error("Profile lookup failed:", error);
    await supabaseClient.auth.signOut();
    window.location.replace("index.html");
    return null;
  }

  if (!roles.includes(profile.role)) {
    // Signed in, but on the wrong page: send them to their own dashboard.
    window.location.replace(ROLE_PAGES[profile.role] || "index.html");
    return null;
  }
  return profile;
}

async function signOutAndGoHome() {
  await supabaseClient.auth.signOut();
  window.location.replace("index.html");
}

document.addEventListener("DOMContentLoaded", () => {
  // ---- Logout button (dashboard pages) ----
  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) logoutBtn.addEventListener("click", signOutAndGoHome);

  // ---- Login form (index.html) ----
  const form = document.getElementById("loginForm");
  if (!form) return;

  const message = document.getElementById("loginMessage");
  const show = (text, ok = false) => {
    message.className = ok ? "message success" : "message";
    message.textContent = text;
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    btn.disabled = true;
    show("Signing in…", true);

    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) {
      btn.disabled = false;
      show("Invalid email or password.");
      return;
    }

    const { data: profile, error: pErr } = await fetchMyProfile(data.user.id);
    if (pErr) {
      console.error("Profile lookup failed:", pErr);
      await supabaseClient.auth.signOut();
      btn.disabled = false;
      show("Could not load your profile: " + pErr.message);
      return;
    }
    if (!profile) {
      await supabaseClient.auth.signOut();
      btn.disabled = false;
      show("Your profile is not configured. Contact the administrator.");
      return;
    }

    window.location.replace(ROLE_PAGES[profile.role] || "index.html");
  });
});
