(function () {
  const token = document.querySelector('meta[name="git-token"]').content;
  const $ = (id) => document.getElementById(id);
  let lang = localStorage.getItem("git.dash.lang") || "he";

  function authHeaders() {
    return { authorization: "Bearer " + token, "content-type": "application/json" };
  }

  async function refresh() {
    const res = await fetch("/api/local/status", { headers: authHeaders() });
    const data = await res.json();
    $("code").textContent = data.code;
    $("qr").src = data.qrDataUrl;
    $("phoneUrl").textContent = data.phoneUrl;
    $("caUrl").textContent = data.caUrl;
    $("keyHint").textContent = data.hasKey ? data.keyHint : "";
    $("owner").value = data.ownerName || "";
    $("city").value = data.city || "";
    $("voice").value = data.ttsVoice || "Charon";
    $("sens").value = String(data.wakeSensitivity ?? 55);
    $("live").checked = Boolean(data.useLive);
    $("enter").checked = data.confirmBeforeEnter !== false;
    $("platform").textContent = data.platform === "windows" ? "Windows" : "dry-run";
    $("log").replaceChildren();
    for (const row of data.log || []) {
      const item = document.createElement("li");
      item.textContent = row.at + " " + row.type + " " + (row.ok ? "ok" : "fail") + " " + (row.summary || "");
      $("log").appendChild(item);
    }
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "he" ? "rtl" : "ltr";
    $("codeLabel").textContent = lang === "he" ? "קוד לטלפון" : "Phone code";
    $("rotate").textContent = lang === "he" ? "קוד חדש" : "New code";
    $("unpair").textContent = lang === "he" ? "ניתוק טלפונים" : "Unpair phones";
    $("settingsTitle").textContent = lang === "he" ? "הגדרות" : "Settings";
    $("nameLabel").firstChild.textContent = lang === "he" ? "שם " : "Name ";
    $("cityLabel").firstChild.textContent = lang === "he" ? "עיר " : "City ";
    $("save").textContent = lang === "he" ? "שמירה" : "Save";
    $("test").textContent = lang === "he" ? "בדיקת מפתח" : "Test key";
    $("logTitle").textContent = lang === "he" ? "יומן" : "Action log";
    document.querySelectorAll(".lang button").forEach((button) => button.classList.toggle("on", button.dataset.lang === lang));
  }

  document.querySelectorAll(".lang button").forEach((button) => {
    button.addEventListener("click", () => {
      lang = button.dataset.lang;
      localStorage.setItem("git.dash.lang", lang);
      applyLang();
    });
  });

  $("settings").addEventListener("submit", async (event) => {
    event.preventDefault();
    const patch = {
      ownerName: $("owner").value,
      city: $("city").value,
      ttsVoice: $("voice").value,
      wakeSensitivity: Number($("sens").value),
      useLive: $("live").checked,
      confirmBeforeEnter: $("enter").checked,
      uiLanguage: lang,
    };
    if ($("key").value.trim()) patch.geminiApiKey = $("key").value.trim();
    const res = await fetch("/api/local/settings", { method: "POST", headers: authHeaders(), body: JSON.stringify(patch) });
    const data = await res.json();
    $("testOut").textContent = data.ok ? (lang === "he" ? "נשמר." : "Saved.") : (data.error || "error");
    $("key").value = "";
    refresh();
  });

  $("test").addEventListener("click", async () => {
    const res = await fetch("/api/local/test", { method: "POST", headers: authHeaders(), body: "{}" });
    const data = await res.json();
    $("testOut").textContent = data.ok ? data.message : data.message;
  });
  $("rotate").addEventListener("click", async () => {
    await fetch("/api/local/rotate", { method: "POST", headers: authHeaders(), body: "{}" });
    refresh();
  });
  $("unpair").addEventListener("click", async () => {
    await fetch("/api/local/unpair", { method: "POST", headers: authHeaders(), body: "{}" });
    refresh();
  });

  applyLang();
  refresh();
})();
