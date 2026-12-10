import { API_ORIGIN } from "./api.js";

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function link(text, href, className) {
  const node = el("a", className, text);
  node.href = href;
  return node;
}

export function button(text, action, className = "button button-secondary") {
  const node = el("button", className, text);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const nameOf = (user) => user?.displayName || user?.username || "Someone";
export const profileUrl = (user) => `profile.html?u=${encodeURIComponent(user.username)}`;
export const capsuleUrl = (id) => `capsule.html?id=${encodeURIComponent(String(id).startsWith("api:") ? id : `api:${id}`)}`;
const validDate = (iso) => iso && Number.isFinite(Date.parse(iso));
// The interface is in English, so dates are too, whatever the browser's locale: "2 Dec 2031".
export const LOCALE = "en-GB";
export const dateLabel = (iso) => validDate(iso)
  ? new Date(iso).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" }).replace("Sept", "Sep") : "";
/* A Date in the local "2026-10-30T15:42" form that datetime-local inputs use. */
export function toLocalInputValue(date) {
  const two = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });
export function relativeTime(iso) {
  if (!validDate(iso)) return "";
  const seconds = (Date.parse(iso) - Date.now()) / 1000;
  const steps = [[60, "second"], [3600, "minute"], [86400, "hour"], [604800, "day"], [2629800, "week"], [31557600, "month"]];
  if (Math.abs(seconds) < 45) return "just now";
  for (let i = 1; i < steps.length; i += 1) {
    if (Math.abs(seconds) < steps[i][0]) return relative.format(Math.round(seconds / steps[i - 1][0]), steps[i][1]);
  }
  return relative.format(Math.round(seconds / 31557600), "year");
}

export function timeTag(iso, text = relativeTime(iso)) {
  const node = el("time", "", text);
  if (validDate(iso)) {
    node.dateTime = iso;
    node.title = new Date(iso).toLocaleString(LOCALE);
  }
  return node;
}

/* Countdowns. One ticker updates every [data-countdown] on the page. */
export function splitTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}
const pad = (n) => String(n).padStart(2, "0");
export function countdownText(iso, style = "short") {
  const left = Date.parse(iso) - Date.now();
  if (left <= 0) return "Ready now";
  const { days, hours, minutes, seconds } = splitTime(left);
  const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  if (style === "clock") return days ? `${days.toLocaleString(LOCALE)} d ${clock}` : clock;
  if (days >= 730) return `In ${Math.round(days / 365.25)} years`;
  if (days >= 2) return `In ${days} days`;
  if (days === 1) return `In 1 day ${hours} h`;
  return `In ${clock}`;
}
let ticker = null;
export function startTicker() {
  const run = () => {
    const nodes = document.querySelectorAll("[data-countdown]");
    if (!nodes.length) {
      clearInterval(ticker);
      ticker = null;
      return;
    }
    for (const node of nodes) {
      const text = countdownText(node.dataset.countdown, node.dataset.style);
      if (node.textContent === text) continue;
      node.textContent = text;
    }
  };
  run();
  if (!ticker) ticker = setInterval(run, 1000);
}

export const REACTIONS = [["heart", "❤️", "Heart"], ["tear", "😢", "Tear"], ["laugh", "😂", "Laugh"],
  ["wow", "😮", "Wow"], ["fire", "🔥", "Fire"]];

/* Avatars: a photo, or initials on one of eight inks, picked from the username. */
const INKS = ["#2F6FB5", "#7A4FA3", "#367867", "#A8446C", "#B25032", "#1C6A70", "#935320", "#44548B"];
function initials(user) {
  const words = nameOf(user).replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
  return letters.toUpperCase();
}
function inkFor(user) {
  const key = user?.username || nameOf(user);
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return INKS[hash % INKS.length];
}

export function avatar(user, size = "") {
  const className = `avatar${size ? ` avatar-${size}` : ""}`;
  const fallback = el("span", className, initials(user));
  fallback.style.setProperty("--avatar-ink", inkFor(user));
  fallback.setAttribute("aria-hidden", "true");
  if (!user?.avatarUrl) return fallback;
  try {
    const url = new URL(user.avatarUrl, API_ORIGIN || location.origin);
    if (!["http:", "https:"].includes(url.protocol)) return fallback;
    const img = el("img", className);
    img.alt = "";
    img.src = url.href;
    img.addEventListener("error", () => img.replaceWith(fallback), { once: true });
    return img;
  } catch {
    return fallback;
  }
}

export function person(user, size = "") {
  const anchor = el("a", "person");
  anchor.href = profileUrl(user);
  const names = el("span", "person-names");
  names.append(el("span", "person-name", nameOf(user)));
  if (user.displayName && user.displayName !== user.username) {
    names.append(el("span", "person-handle", `@${user.username}`));
  }
  anchor.append(avatar(user, size), names);
  return anchor;
}

export function avatarStack(users, limit = 5) {
  const stack = el("span", "avatar-stack");
  users.slice(0, limit).forEach((user) => {
    const face = avatar(user, "sm");
    face.title = nameOf(user);
    stack.append(face);
  });
  if (users.length > limit) stack.append(el("span", "avatar avatar-sm avatar-more", `+${users.length - limit}`));
  return stack;
}

/* Icons for the tab bar and small controls. Paths are 24×24, drawn with a stroke. */
const ICONS = {
  home: "M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5h4v5",
  feed: "M4 6h16M4 12h16M4 18h10",
  friends: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c.6-3.3 3-5 6-5s5.4 1.7 6 5M16 4.4a3.5 3.5 0 0 1 0 6.2M18 15c1.6.7 2.7 2.4 3 5",
  create: "M3 7h18v12H3zM3 7l9 7 9-7",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
  download: "M12 4v11m-5-5 5 5 5-5M5 20h14",
  photo: "M4 6h16v13H4zM4 16l5-5 4 4 2-2 5 5M15.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3",
  note: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  song: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  theme: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z",
};
export function icon(name, className = "icon") {
  return svg("svg", { viewBox: "0 0 24 24", class: className, "aria-hidden": "true", focusable: "false" },
    svg("path", { d: ICONS[name] }));
}

const STATUSES = ["sealed", "ready", "opened"];
const statusOf = (capsule) => STATUSES.includes(capsule.status) ? capsule.status : "sealed";

/* Every capsule has one of six colours, picked from its id, and keeps it everywhere. */
const COLORS = ["red", "gold", "teal", "pink", "blue", "violet"];
const keyOf = (capsule) => String(capsule.id ?? "").replace(/^api:/, "");
export function capsuleColor(capsule) {
  let hash = Number(keyOf(capsule));
  if (!Number.isSafeInteger(hash)) hash = [...keyOf(capsule)].reduce((sum, char) => sum + char.codePointAt(0), 0);
  return COLORS[hash % COLORS.length];
}
const scene = (name) => `img/scene/${name}.webp`;
export const hollowImage = (capsule, lit = false) => `url("${scene(`hole-${capsuleColor(capsule)}${lit ? "-lit" : ""}`)}")`;

/* The rendered picture of a capsule in its hollow. Decoration: the text beside it says the same. */
export function capsulePicture(capsule, className = "") {
  const img = el("img", className);
  img.alt = "";
  img.width = img.height = 640;
  img.loading = "lazy";
  img.src = scene(`${statusOf(capsule)}-${capsuleColor(capsule)}`);
  return img;
}

/* The capsule alone, its cap a separate piece: for the dig-up stage and the opened page. */
export function capsuleSprite(capsule, { empty = false, className = "sprite" } = {}) {
  const box = el("div", className);
  box.setAttribute("aria-hidden", "true");
  for (const part of [empty ? "empty" : "body", "cap"]) {
    const img = el("img", `sprite-${part === "cap" ? "cap" : "body"}`);
    img.alt = "";
    img.draggable = false;
    img.src = scene(`capsule-${capsuleColor(capsule)}-${part}`);
    box.append(img);
  }
  return box;
}

function whenText(capsule) {
  if (capsule.status === "opened") return `Opened ${dateLabel(capsule.openedAt || capsule.openAt)}`;
  if (capsule.status === "ready") return "Ready to open";
  return capsule.openAt ? countdownText(capsule.openAt) : "Opens on a secret date";
}

/* A capsule as a card: its picture, its title, who it's from and when it opens. */
export function capsuleCard(capsule, { href = capsuleUrl(capsule.id), from = capsule.owner, extra } = {}) {
  const card = el("article", `capsule-card is-${statusOf(capsule)}`);
  card.dataset.capsule = capsuleColor(capsule);
  const words = el("div", "capsule-card-words");
  const title = el("h3");
  title.append(link(capsule.title, href));
  const when = el("p", "capsule-card-when", whenText(capsule));
  if (capsule.status === "sealed" && capsule.openAt) when.dataset.countdown = capsule.openAt;
  words.append(title);
  if (from) words.append(el("p", "capsule-card-when", `From ${nameOf(from)}`));
  words.append(when);
  if (extra) words.append(extra);
  card.append(capsulePicture(capsule), words);
  return card;
}

/* A capsule as a list row: its picture, its title, a line under it, and when it opens. */
export function capsuleRow(capsule, { href = capsuleUrl(capsule.id), meta, when }) {
  const row = el("article", `list-row is-${capsule.status}`);
  const body = el("div", "row-body");
  const title = el("h3", "row-title");
  title.append(link(capsule.title, href));
  body.append(title, el("p", "row-meta", meta));
  row.append(capsulePicture(capsule, "thumb"), body, when);
  return row;
}

export function emptyState(text, action) {
  const box = el("div", "empty-state");
  box.append(el("p", "", text));
  if (action) box.append(action);
  return box;
}

/* Toast: a short confirmation at the bottom of the screen, announced politely. */
let toastTimer = null;
export function toast(message) {
  let node = document.querySelector(".toast");
  if (!node) {
    node = el("p", "toast");
    node.setAttribute("role", "status");
    document.body.append(node);
  }
  node.textContent = message;
  node.classList.add("is-shown");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("is-shown"), 3200);
}

/* Confirm: a modal <dialog> that resolves true only when the reader confirms. */
export function confirmDialog({ title, body, confirm = "Confirm", cancel = "Cancel", danger = false }) {
  return new Promise((resolve) => {
    const dialog = el("dialog", "confirm-dialog");
    const heading = el("h2", "", title);
    heading.id = `dialog-${Date.now()}`;
    dialog.setAttribute("aria-labelledby", heading.id);
    const actions = el("div", "action-row");
    const no = button(cancel, () => dialog.close("cancel"));
    const yes = button(confirm, () => dialog.close("confirm"), `button ${danger ? "button-danger" : "button-primary"}`);
    actions.append(no, yes);
    dialog.append(heading, el("p", "", body), actions);
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "confirm");
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
    no.focus();
  });
}

export function showList(target, records, render, empty) {
  const fallback = typeof empty === "string" ? emptyState(empty) : empty;
  target.replaceChildren(...(records.length ? records.map(render) : [fallback]));
}
