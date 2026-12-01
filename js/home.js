import { applyLock, getBrowserCapsules, getServerCapsules, requestApi, requireAuth } from "./api.js";
import {
  avatar, capsuleRow, capsuleUrl, countdownText, dateLabel, el, emptyState, link, nameOf, showList, stamp, startTicker,
} from "./ui.js";
import "./nav.js";

const $ = (id) => document.getElementById(id);
const archiveQuery = $("archive-query");
const archiveStatus = $("archive-status");
const archive = $("archive");
const params = new URLSearchParams(location.search);
archiveQuery.value = params.get("q") || "";
const statusParam = params.get("status");
if (["sealed", "ready", "opened"].includes(statusParam)) archiveStatus.value = statusParam;
const byOpening = (a, b) => Date.parse(a.openAt) - Date.parse(b.openAt);
const isServer = (capsule) => String(capsule.id).startsWith("api:");
const hrefFor = (capsule) => isServer(capsule) ? capsuleUrl(capsule.id) : `capsule.html?id=${encodeURIComponent(capsule.id)}`;
const localRow = (capsule) => capsuleRow(capsule, hrefFor(capsule));
const IN_TRANSIT_LIMIT = 8;

function showArchive(records) {
  const search = archiveQuery.value.trim().toLowerCase();
  const status = archiveStatus.value;
  const filtered = records.filter((capsule) => capsule.title.toLowerCase().includes(search)
    && (!status || capsule.status === status));
  const empty = records.length
    ? "No capsules match. Clear the search or pick another status."
    : emptyState("Every capsule you seal lands here, sealed or opened.", link("Start your first capsule", "create.html"));
  showList(archive, filtered, localRow, empty);
}

function updateArchive(records) {
  const url = new URL(location.href);
  for (const [key, value] of [["q", archiveQuery.value.trim()], ["status", archiveStatus.value]]) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(null, "", url);
  showArchive(records);
}

function readyCard(capsule) {
  const card = el("article", "ready-card");
  const body = el("div", "ready-body");
  const title = el("h3", "", capsule.title);
  const from = capsule.owner && capsule.myRole !== "owner" ? `From ${nameOf(capsule.owner)}. ` : "";
  body.append(title, el("p", "ready-meta", `${from}Sealed ${dateLabel(capsule.createdAt)}, ready since ${dateLabel(capsule.openAt)}.`),
    link("Break the seal", hrefFor(capsule), "button button-primary"));
  card.append(stamp(capsule, { href: hrefFor(capsule), size: "lg", from: null }), body);
  return card;
}

function transitStamp(capsule) {
  return stamp(capsule, { href: hrefFor(capsule), from: capsule.myRole === "owner" ? null : capsule.owner });
}

function inboxRow(capsule) {
  const row = el("article", `inbox-row is-${capsule.status}`);
  const sender = capsule.owner || { username: "?" };
  const body = el("div", "row-body");
  const title = el("h3", "row-title");
  title.append(link(capsule.title, hrefFor(capsule)));
  const role = capsule.myRole === "contributor" ? "asked you to add a note" : "sent you a capsule";
  body.append(el("p", "row-kicker", `${nameOf(sender)} ${role}`), title);
  const when = el("p", "row-when");
  if (capsule.status === "opened") when.textContent = `Opened ${dateLabel(capsule.openedAt)}`;
  else if (capsule.status === "ready") when.textContent = "Ready to open";
  else if (!capsule.openAt) when.textContent = "Opening date is a secret";
  else {
    when.dataset.countdown = capsule.openAt;
    when.textContent = countdownText(capsule.openAt);
  }
  row.append(avatar(sender, "lg"), body, when);
  return row;
}

function stats(data) {
  const items = [["sealed", "Sealed"], ["ready", "Ready"], ["opened", "Opened"], ["inbox", "In your inbox"], ["friends", "Friends"]];
  $("stats").replaceChildren(...items.map(([key, label]) => {
    const item = el("div", key === "ready" && data[key] ? "stat is-hot" : "stat");
    item.append(el("dt", "", label), el("dd", "", data[key] ?? 0));
    return item;
  }));
  if (data.nextOpenAt) {
    const next = $("next-open");
    next.textContent = "";
    const when = el("span");
    when.dataset.countdown = data.nextOpenAt;
    when.textContent = countdownText(data.nextOpenAt);
    next.append("Your next capsule opens ", el("strong", "", dateLabel(data.nextOpenAt)), ". ", when, ".");
    startTicker();
  }
}

function greet(user) {
  const hour = new Date().getHours();
  const part = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  $("greeting").textContent = `${part}, ${nameOf(user).split(" ")[0]}`;
}

function dashboard() {
  requestApi("/auth/me").then(greet).catch(() => {});

  getServerCapsules().then((mine) => {
    const records = [...mine, ...getBrowserCapsules().map(applyLock)];
    const ready = records.filter((capsule) => capsule.status === "ready").sort(byOpening);
    $("ready-section").hidden = !ready.length;
    showList($("ready"), ready, readyCard, "");
    const sealed = records.filter((capsule) => capsule.status === "sealed").sort((a, b) =>
      (a.openAt ? Date.parse(a.openAt) : Infinity) - (b.openAt ? Date.parse(b.openAt) : Infinity));
    showList($("soon"), sealed.slice(0, IN_TRANSIT_LIMIT), transitStamp,
      emptyState("Nothing in transit. Seal a letter and it travels here until its day.", link("Start a capsule", "create.html")));
    if (sealed.length > IN_TRANSIT_LIMIT) {
      const more = link(`See all ${sealed.length} sealed capsules`, "home.html?status=sealed#archive-title", "grid-more");
      $("soon").append(more);
    }
    showArchive(records);
    archiveQuery.addEventListener("input", () => updateArchive(records));
    archiveStatus.addEventListener("change", () => updateArchive(records));
    startTicker();
  }).catch((error) => {
    for (const id of ["soon", "archive"]) $(id).textContent = `Couldn’t load your capsules. ${error.message} Reload the page to try again.`;
  });

  getServerCapsules("inbox").then((records) => {
    showList($("inbox"), records.filter((capsule) => ["recipient", "contributor"].includes(capsule.myRole)),
      inboxRow, emptyState("When a friend sends you a capsule or asks you to add a note, it arrives here.", link("Find friends", "friends.html")));
    startTicker();
  }).catch((error) => { $("inbox").textContent = `Couldn’t load your inbox. ${error.message}`; });

  requestApi("/me/stats").then(stats).catch((error) => { $("stats").textContent = `Capsule stats are unavailable. ${error.message}`; });
}

if (requireAuth()) dashboard();
