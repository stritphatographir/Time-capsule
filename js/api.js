const DEMO_CAPSULE_ID = "demo";
const liveServerHost = window.location.hostname === "localhost" ? "localhost" : "127.0.0.1";
const API_ORIGIN = window.location.pathname.startsWith("/app/")
  ? ""
  : `http://${liveServerHost}:8000`;

class ApiError extends Error {
  constructor(response, error) {
    super(error?.message || `The API returned status ${response.status}.`);
    this.status = response.status;
    this.code = error?.code;
    this.fields = error?.fields || [];
  }
}

const TOKEN_KEY = "time-capsule-token";
const token = () => localStorage.getItem(TOKEN_KEY);
const setToken = (value) => value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY);

function loginUrl() {
  return `login.html?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
}

function requireAuth() {
  if (token()) return true;
  location.replace(loginUrl());
  return false;
}

async function requestApi(path, options = {}) {
  const { auth = true, raw = false, ...init } = options;
  const headers = new Headers(init.headers);
  const accessToken = auth && token();
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  let response;
  try {
    response = await fetch(API_ORIGIN + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      ...init,
      headers,
    });
  } catch (error) {
    if (error.name === "TimeoutError") throw new Error("The Time Capsule API took too long to respond.");
    throw new Error("Can’t reach the Time Capsule API. Check that the server is running.");
  }

  if (!response.ok) {
    if (response.status === 401 && auth && (!accessToken || accessToken === token())) {
      setToken(null);
      location.replace(loginUrl());
    }
    const data = await response.json().catch(() => null);
    throw new ApiError(response, data?.error);
  }
  if (raw) return response.blob();
  return response.status === 204 ? null : response.json();
}

function sendJson(path, method, body, options) {
  return requestApi(path, {
    ...options,
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function uploadFile(path, file) {
  const body = new FormData();
  body.append("file", file);
  return requestApi(path, { method: "POST", body, signal: AbortSignal.timeout(60000) });
}

function errorText(error) {
  return [error.message, ...(error.fields || []).map((field) => field.message)].filter(Boolean).join(" ");
}

function requestCapsules(path = "", options = {}) {
  return requestApi("/capsules" + path, options);
}

function submitCapsuleNote(id, signature, text) {
  return requestCapsules(`/${id.slice(4)}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ signature, text }),
  });
}

function saveReflection(id, text) {
  return requestCapsules(`/${id.slice(4)}/reflection`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
}

function searchSongsOnServer(query) {
  return requestApi(`/songs/search?${new URLSearchParams({ q: query })}`);
}

function songStoreUrl(song) {
  try {
    const url = new URL(song.storeUrl);
    if (url.protocol === "https:" && ["music.apple.com", "itunes.apple.com"].includes(url.hostname)) {
      return url.href;
    }
  } catch {
    // В старых капсулах ссылки на песню может не быть.
  }
  return null;
}

function isApiCapsuleId(id) {
  return /^api:[1-9]\d*$/.test(id);
}

function apiCapsule(record) {
  // У примера и записи в базе может быть один номер. Префикс отличает их в ссылках.
  return { ...record, id: `api:${record.id}` };
}

async function getServerCapsules(scope = "mine") {
  const pageSize = 100;
  const all = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await requestCapsules(`?scope=${scope}&limit=${pageSize}&offset=${offset}`);
    all.push(...page.map(apiCapsule));
    if (page.length < pageSize) return all;
  }
}

async function getExamples() {
  const response = await fetch("capsules.json");
  if (!response.ok) throw new Error(`Couldn’t load the example capsules (${response.status}).`);
  return response.json();
}

function getBrowserCapsules() {
  try {
    const saved = JSON.parse(localStorage.getItem("capsules") || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

// Старые отметки об открытии ищем по тому же ключу.
const brokenKey = (id) => `capsule-broken:${id}`;

function wasBroken(capsule) {
  if (capsule.demo) return false;
  try {
    return localStorage.getItem(brokenKey(capsule.id)) === "1";
  } catch {
    return false;
  }
}

function browserCapsuleStatus(capsule) {
  if (Date.parse(capsule.openAt) <= Date.now()) {
    return wasBroken(capsule) ? "opened" : "ready";
  }
  return "sealed";
}

function applyLock(capsule) {
  const status = browserCapsuleStatus(capsule);
  if (status === "opened") return { ...capsule, status };
  const { message, song, prediction, notes, media, ...metadata } = capsule;
  return { ...metadata, status };
}

async function findBrowserCapsule(id, demoOpenAt) {
  const examples = await getExamples();
  const example = examples.find((item) => String(item.id) === id);
  if (example && demoOpenAt) {
    return { ...example, openAt: demoOpenAt, demo: true };
  }
  if (example?.id === DEMO_CAPSULE_ID) return null;
  return example ?? getBrowserCapsules().find((item) => String(item.id) === id);
}

async function getCapsule(id, demoOpenAt = null) {
  const browserCapsule = isApiCapsuleId(id) ? null : await findBrowserCapsule(id, demoOpenAt);
  if (browserCapsule) return applyLock(browserCapsule);
  if (isApiCapsuleId(id) || /^[1-9]\d*$/.test(id)) {
    try {
      const number = id.replace(/^api:/, "");
      const path = token() ? `/capsules/${number}` : `/public/capsules/${number}`;
      return apiCapsule(await requestApi(path, { auth: Boolean(token()) }));
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  return null;
}

export {
  DEMO_CAPSULE_ID, apiCapsule, applyLock, createCapsule, errorText, getBrowserCapsules,
  getCapsule, getExamples, getServerCapsules, isApiCapsuleId, loginUrl, openCapsule,
  requestApi, requireAuth, saveReflection, searchSongsOnServer, sendJson, setToken,
  songStoreUrl, submitCapsuleNote, token, uploadFile,
};

async function createCapsule(payload) {
  const record = await requestCapsules("", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return apiCapsule(record);
}

async function openBrowserCapsule(id, demoOpenAt) {
  const capsule = await findBrowserCapsule(id, demoOpenAt);
  if (!capsule) throw new Error("We couldn’t find this capsule.");
  if (browserCapsuleStatus(capsule) === "sealed") {
    throw new Error("The opening date hasn’t arrived yet.");
  }

  if (!capsule.demo) {
    try {
      localStorage.setItem(brokenKey(capsule.id), "1");
    } catch {
      // Если браузер не даёт записать отметку, письмо всё равно откроется в этой вкладке.
    }
  }
  return { ...capsule, status: "opened" };
}

async function openCapsule(id, demoOpenAt = null) {
  if (!isApiCapsuleId(id)) return openBrowserCapsule(id, demoOpenAt);

  try {
    return apiCapsule(await requestCapsules(`/${id.slice(4)}/open`, { method: "POST" }));
  } catch (error) {
    // Если печать уже сняли в другой вкладке, просто перечитываем капсулу.
    if (error.code !== "already_opened") throw error;
    const capsule = await getCapsule(id);
    if (capsule?.status === "opened") return capsule;
    throw error;
  }
}
