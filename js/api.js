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

/* ---------- Session: the JWT in localStorage ---------- */
const TOKEN_KEY = "time-capsule-token";
// Treat a token as expired a few seconds early so a request never races the deadline.
const EXPIRY_SKEW_MS = 5000;

function readStored() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** The `exp` claim in ms, null when the token has none, or undefined when it is not a JWT. */
function tokenExpiry(value) {
  const parts = String(value).split(".");
  if (parts.length !== 3) return undefined;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    if (!claims || typeof claims !== "object") return undefined;
    return typeof claims.exp === "number" ? claims.exp * 1000 : null;
  } catch {
    return undefined;
  }
}

function setToken(value) {
  cachedUser = null;
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Without storage the session lasts for this page only.
  }
  window.dispatchEvent(new Event("session-change"));
}

/** The stored token, or null. An expired or malformed token is cleared and counts as signed out. */
function token() {
  const value = readStored();
  if (!value) return null;
  const expiry = tokenExpiry(value);
  if (expiry === undefined || (expiry !== null && expiry - EXPIRY_SKEW_MS <= Date.now())) {
    setToken(null);
    return null;
  }
  return value;
}

/* ---------- Where to go after logging in ---------- */
const NEXT_PAGES = /^(?:home|create|capsule|feed|friends|profile)\.html$/;

/** A same-origin app path from `next`, or null. Only known pages in the app's own folder pass. */
function safeNext(next) {
  if (!next) return null;
  try {
    const url = new URL(next, location.href);
    const directory = new URL(".", location.href).pathname;
    const folder = url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1);
    const page = url.pathname.slice(folder.length);
    if (url.origin !== location.origin || folder !== directory || !NEXT_PAGES.test(page)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

function loginUrl(page = "login.html") {
  const next = safeNext(location.pathname + location.search + location.hash);
  return next ? `${page}?${new URLSearchParams({ next })}` : page;
}

function signOutTo(url) {
  setToken(null);
  location.replace(url);
}

let expiryTimer = null;
function watchExpiry() {
  const expiry = tokenExpiry(readStored());
  clearTimeout(expiryTimer);
  // setTimeout overflows past ~24.8 days; a session that long is re-checked on the next page load.
  if (!expiry || expiry - Date.now() > 2 ** 31 - 1) return;
  expiryTimer = setTimeout(() => signOutTo(loginUrl()), Math.max(0, expiry - EXPIRY_SKEW_MS - Date.now()));
}

/** On pages that need an account: redirect to login now, or as soon as the token expires. */
function requireAuth() {
  if (!token()) {
    location.replace(loginUrl());
    return false;
  }
  watchExpiry();
  return true;
}

/* ---------- Requests ---------- */
// onUnauthorized: "redirect" signs out and sends the reader to login; "throw" leaves it to the caller.
async function requestApi(path, options = {}) {
  const { auth = true, raw = false, onUnauthorized = "redirect", ...init } = options;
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
    // React only while our token is still current (or already cleared by a sibling request);
    // a different token means another tab logged in again meanwhile.
    const stored = readStored();
    if (response.status === 401 && accessToken && (stored === accessToken || stored === null)) {
      if (onUnauthorized === "redirect") signOutTo(loginUrl());
      else if (stored) setToken(null);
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

/* One /auth/me request per page, shared by the nav and the page script. */
let cachedUser = null;
function currentUser() {
  if (!token()) return Promise.reject(new Error("You’re not logged in."));
  // A stale token here is the page's business, not the nav's: callers that need an account redirect themselves.
  cachedUser ??= requestApi("/auth/me", { onUnauthorized: "throw" }).catch((error) => {
    cachedUser = null;
    throw error;
  });
  return cachedUser;
}
function updateCurrentUser(user) {
  cachedUser = Promise.resolve(user);
}

/* Server settings that are public, such as the Google client id and the minimum lead time. */
let cachedConfig = null;
function authConfig() {
  cachedConfig ??= requestApi("/auth/config", { auth: false }).catch(() => ({}));
  return cachedConfig;
}

/* ---------- Capsules ---------- */
function requestCapsules(path = "", options = {}) {
  return requestApi("/capsules" + path, options);
}

const capsuleNumber = (id) => String(id).replace(/^api:/, "");

function submitCapsuleNote(id, signature, text) {
  return sendJson(`/capsules/${capsuleNumber(id)}/notes`, "POST", { signature, text });
}

function saveReflection(id, text) {
  return sendJson(`/capsules/${capsuleNumber(id)}/reflection`, "PUT", { text });
}

async function updateCapsule(id, fields) {
  return apiCapsule(await sendJson(`/capsules/${capsuleNumber(id)}`, "PATCH", fields));
}

function deleteCapsule(id) {
  return requestApi(`/capsules/${capsuleNumber(id)}`, { method: "DELETE" });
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

async function getPublicCapsule(number) {
  try {
    return apiCapsule(await requestApi(`/public/capsules/${number}`, { auth: false }));
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/** A capsule from the API. Signed out, or with a stale token, it falls back to the public view. */
async function getCapsule(id) {
  if (!isApiCapsuleId(id) && !/^[1-9]\d*$/.test(id)) return null;
  const number = capsuleNumber(id);
  if (!token()) return getPublicCapsule(number);
  try {
    return apiCapsule(await requestCapsules(`/${number}`, { onUnauthorized: "throw" }));
  } catch (error) {
    if (error.status === 401) return getPublicCapsule(number);
    if (error.status === 404) return null;
    throw error;
  }
}

async function createCapsule(payload) {
  return apiCapsule(await sendJson("/capsules", "POST", payload));
}

async function openCapsule(id) {
  try {
    return apiCapsule(await requestCapsules(`/${capsuleNumber(id)}/open`, { method: "POST" }));
  } catch (error) {
    // Если печать уже сняли в другой вкладке, просто перечитываем капсулу.
    if (error.code !== "already_opened") throw error;
    const capsule = await getCapsule(id);
    if (capsule?.status === "opened") return capsule;
    throw error;
  }
}

export {
  API_ORIGIN, authConfig, capsuleNumber, createCapsule, currentUser, deleteCapsule, errorText, getCapsule, getServerCapsules,
  isApiCapsuleId, loginUrl, openCapsule, requestApi, requireAuth, safeNext, saveReflection, searchSongsOnServer,
  sendJson, setToken, songStoreUrl, submitCapsuleNote, token, updateCapsule, updateCurrentUser, uploadFile,
};
