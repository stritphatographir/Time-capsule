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
export const dateLabel = (iso) => validDate(iso)
  ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso)) : "";
// Postmarks always read "2 Dec 2031", whatever the browser locale.
export const postmarkDate = (iso) => validDate(iso)
  ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).replace("Sept", "Sep") : "";

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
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
    node.title = new Date(iso).toLocaleString();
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
  if (style === "clock") return days ? `${days.toLocaleString()} d ${clock}` : clock;
  if (days >= 730) return `In ${Math.floor(days / 365.25)} years`;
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
      const grew = text.length !== node.textContent.length;
      node.textContent = text;
      if (grew && node.closest?.(".postmark")) fitArc(node.parentNode);
    }
  };
  run();
  if (!ticker) ticker = setInterval(run, 1000);
}

/* Avatars: a photo, or initials on a postal-ink colour picked from the username. */
const INKS = ["#2B57A6", "#C22F3C", "#1F7A5C", "#7B4EA3", "#9C5418", "#1D2742", "#136C83"];
export function initials(user) {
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
    const url = new URL(user.avatarUrl, location.origin);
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
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5",
  download: "M12 4v11m-5-5 5 5 5-5M5 20h14",
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm-6-3a6 6 0 0 0 12 0M12 18v3",
  photo: "M4 6h16v13H4zM4 16l5-5 4 4 2-2 5 5M15.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3",
  note: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
  theme: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z",
};
export function icon(name, className = "icon") {
  return svg("svg", { viewBox: "0 0 24 24", class: className, "aria-hidden": "true", focusable: "false" },
    svg("path", { d: ICONS[name] }));
}

/* Postmark: two rings, a word on the top arc, the date in the middle, a countdown on the bottom arc. */
// Arc text that runs past the end of its path is cut off, so long words shrink to fit
// a share of the arc instead: about 120 user units at the bottom, 80 at the top.
const ARC_ROOM = { top: Math.PI * 38 * 0.66, bottom: Math.PI * 47 * 0.62 };
function fitArc(text) {
  if (!text?.isConnected || typeof text.getComputedTextLength !== "function") return;
  text.style.fontSize = "";
  const room = ARC_ROOM[text.dataset.arc];
  let length = 0;
  try {
    length = text.getComputedTextLength();
  } catch {
    return;
  }
  if (!length || length <= room) return;
  const size = parseFloat(getComputedStyle(text).fontSize) || 12;
  text.style.fontSize = `${Math.max(6, size * room / length).toFixed(2)}px`;
}
function fitArcs(root = document) {
  root.querySelectorAll?.(".postmark .pm-arc").forEach(fitArc);
}
// Measure after layout and again once the display font arrives.
let fitQueued = false;
function queueFit() {
  if (fitQueued) return;
  fitQueued = true;
  requestAnimationFrame(() => {
    fitQueued = false;
    fitArcs();
  });
}
document.fonts?.ready.then(() => fitArcs());

let postmarkId = 0;
export function postmark({ top, line1, line2, bottom, countdown, style = "short", className = "" }) {
  const id = `pm-${++postmarkId}`;
  const mark = svg("svg", { viewBox: "0 0 120 120", class: `postmark ${className}`.trim(), "aria-hidden": "true" });
  const topArc = svg("path", { id: `${id}-t`, d: "M 22 60 A 38 38 0 0 1 98 60", fill: "none" });
  const bottomArc = svg("path", { id: `${id}-b`, d: "M 13 60 A 47 47 0 0 0 107 60", fill: "none" });
  const arcText = (ref, text, arc) => svg("text", { class: "pm-arc", "data-arc": arc },
    svg("textPath", { href: `#${ref}`, startOffset: "50%", "text-anchor": "middle" }, text));
  const bottomText = arcText(`${id}-b`, bottom || "", "bottom");
  if (countdown) {
    const path = bottomText.firstChild;
    path.dataset.countdown = countdown;
    path.dataset.style = style;
    path.textContent = countdownText(countdown, style);
  }
  mark.append(
    svg("defs", {}, topArc, bottomArc),
    // A thin wash of paper keeps the ink readable where it crosses a stripe or a stamp.
    svg("circle", { cx: 60, cy: 60, r: 58, class: "pm-backing" }),
    svg("circle", { cx: 60, cy: 60, r: 57, class: "pm-ring" }),
    svg("circle", { cx: 60, cy: 60, r: 52.5, class: "pm-ring pm-ring-thin" }),
    arcText(`${id}-t`, top || "", "top"),
    bottomText,
    svg("text", { x: 60, y: line2 ? 59 : 68, class: "pm-day", "text-anchor": "middle" }, line1 || ""),
    svg("text", { x: 60, y: 81, class: "pm-year", "text-anchor": "middle" }, line2 || ""),
  );
  queueFit();
  return mark;
}

export function capsulePostmark(capsule, style = "short") {
  if (capsule.status === "opened") {
    const when = capsule.openedAt || capsule.openAt;
    const [day, month, year] = postmarkDate(when).split(" ");
    return postmark({ top: "Opened", line1: `${day || ""} ${month || ""}`.trim(), line2: year, bottom: "Time Capsule post" });
  }
  if (!capsule.openAt) return postmark({ top: "Opens", line1: "?", bottom: "Date is a secret", className: "is-mystery" });
  const [day, month, year] = postmarkDate(capsule.openAt).split(" ");
  return postmark({
    top: capsule.status === "ready" ? "Ready" : "Opens", line1: `${day} ${month}`, line2: year,
    bottom: capsule.status === "ready" ? "Break the seal" : "", countdown: capsule.status === "ready" ? null : capsule.openAt, style,
  });
}

/* Cancellation lines: drawn over an opened stamp. */
export function cancelLines() {
  const lines = svg("svg", { viewBox: "0 0 160 64", class: "cancel-lines", "aria-hidden": "true", preserveAspectRatio: "none" });
  for (const y of [12, 26, 40, 54]) {
    lines.append(svg("path", { d: `M0 ${y} q 10 -7 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0`, pathLength: 1 }));
  }
  return lines;
}

const STATUS_TEXT = { sealed: "Sealed", ready: "Ready to open", opened: "Opened" };
export function statusText(capsule) {
  return STATUS_TEXT[capsule.status] || capsule.status;
}

/* The stamp: the capsule card. Perforated when sealed, gold when ready, cancelled when opened. */
export function stamp(capsule, { href = capsuleUrl(capsule.id), size = "", from = capsule.owner, postmarkStyle = "short" } = {}) {
  const status = ["sealed", "ready", "opened"].includes(capsule.status) ? capsule.status : "sealed";
  const slot = el("article", `stamp-slot is-${status}${size ? ` stamp-${size}` : ""}`);
  const card = el(href ? "a" : "span", "stamp");
  if (href) card.href = href;
  const face = el("span", "stamp-face");
  const year = capsule.openAt ? new Date(capsule.openAt).getFullYear() : "?";
  face.append(el("span", "stamp-denom", status === "opened" && capsule.openedAt ? new Date(capsule.openedAt).getFullYear() : year));
  face.append(el("span", "stamp-title", capsule.title));
  const caption = from ? `From ${nameOf(from)}` : statusText(capsule);
  face.append(el("span", "stamp-from", caption));
  card.append(face);
  card.setAttribute("aria-label", `${capsule.title}. ${statusText(capsule)}.${from ? ` From ${nameOf(from)}.` : ""}${
    capsule.openAt && status === "sealed" ? ` Opens ${dateLabel(capsule.openAt)}.` : ""}`);
  slot.append(card, capsulePostmark(capsule, postmarkStyle));
  if (status === "opened") slot.append(cancelLines());
  return slot;
}

/* A compact archive row with a tiny stamp swatch. */
export function capsuleRow(capsule, href = capsuleUrl(capsule.id)) {
  const row = el("article", `archive-row is-${capsule.status}`);
  row.append(el("span", "row-swatch"));
  const body = el("div", "row-body");
  const title = el("h3", "row-title");
  title.append(link(capsule.title, href));
  const date = capsule.status === "opened" && capsule.openedAt
    ? `Opened ${dateLabel(capsule.openedAt)}`
    : capsule.mystery && !capsule.openAt ? "Opening date is a secret" : `Opens ${dateLabel(capsule.openAt)}`;
  body.append(title, el("p", "row-meta", date));
  row.append(body, el("span", "row-status", statusText(capsule)));
  return row;
}

export function emptyState(text, action) {
  const box = el("div", "empty-state");
  box.append(el("p", "", text));
  if (action) box.append(action);
  return box;
}

/* A polite status line for announcements, kept out of sight. */
export function liveStatus(className = "visually-hidden") {
  const node = el("p", className);
  node.setAttribute("role", "status");
  return node;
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

/* The envelope: an airmail-bordered front with the stamp, a flap, and the letter inside. */
export function envelope(capsule, { to = "Future you", from = "", greeting = "Dear future me,", postmarkStyle = "short" } = {}) {
  const box = el("div", `envelope is-${capsule.status || "sealed"}`);
  const letter = el("div", "env-letter");
  letter.append(el("p", "", greeting), el("i"), el("i"), el("i"));
  const front = el("div", "env-front");
  const address = el("div", "env-address");
  address.append(el("span", "env-label", "To"), el("span", "env-to", to));
  if (from) address.append(el("span", "env-from", from));
  front.append(address, stamp(capsule, { href: null, from: null, postmarkStyle }));
  box.append(el("div", "env-back"), letter, front, el("div", "env-flap"));
  return box;
}
