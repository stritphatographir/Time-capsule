import { currentUser, getServerCapsules, requestApi, requireAuth } from "./api.js";
import { applyLock, DEMO_CAPSULE_ID, getBrowserCapsules } from "./legacy-demo.js";
import {
  avatar, capsuleRow, capsuleUrl, countdownText, dateLabel, el, emptyState, envelope, link, nameOf, showList, stamp, startTicker,
} from "./ui.js";
import "./nav.js";

const $ = (id) => document.getElementById(id);
const archiveQuery = $("archive-query");
const statusSelect = $("archive-status");
const archive = $("archive");
const archiveAnnouncer = $("archive-results");
const params = new URLSearchParams(location.search);
archiveQuery.value = params.get("q") || "";
const statusParam = params.get("status");
if (["sealed", "ready", "opened"].includes(statusParam)) statusSelect.value = statusParam;
const byOpening = (a, b) => Date.parse(a.openAt) - Date.parse(b.openAt);
const isServer = (capsule) => String(capsule.id).startsWith("api:");
const hrefFor = (capsule) => isServer(capsule) ? capsuleUrl(capsule.id) : `capsule.html?id=${encodeURIComponent(capsule.id)}`;
const localRow = (capsule) => capsuleRow(capsule, hrefFor(capsule));
const fromSomeoneElse = (capsule) => capsule.owner && capsule.myRole && capsule.myRole !== "owner";
const IN_TRANSIT_LIMIT = 8;

function showArchive(records, announce = false) {
  const search = archiveQuery.value.trim().toLowerCase();
  const status = statusSelect.value;
  const filtered = records.filter((capsule) => capsule.title.toLowerCase().includes(search)
    && (!status || capsule.status === status));
  const empty = records.length
    ? "No capsules match. Clear the search or pick another status."
    : emptyState("Every capsule you seal lands here, sealed or opened.", link("Start your first capsule", "create.html"));
  $("archive-filters").hidden = !records.length;
  showList(archive, filtered, localRow, empty);
  if (announce && archiveAnnouncer) {
    archiveAnnouncer.textContent = filtered.length === 1 ? "1 capsule matches." : `${filtered.length} capsules match.`;
  }
}

function updateArchive(records) {
  const url = new URL(location.href);
  for (const [key, value] of [["q", archiveQuery.value.trim()], ["status", statusSelect.value]]) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(null, "", url);
  showArchive(records, true);
}

function readyCard(capsule) {
  const card = el("article", "ready-card");
  const body = el("div", "ready-body");
  const title = el("h3", "", capsule.title);
  body.append(title);
  if (fromSomeoneElse(capsule)) {
    const from = el("p", "ready-from");
    from.append(avatar(capsule.owner, "sm"), "From ", el("strong", "", nameOf(capsule.owner)));
    body.append(from);
  }
  body.append(el("p", "ready-meta", `Sealed ${dateLabel(capsule.createdAt)}, ready since ${dateLabel(capsule.openAt)}.`),
    link("Break the seal", hrefFor(capsule), "button button-primary"));
  card.append(stamp(capsule, { href: hrefFor(capsule), size: "lg", from: fromSomeoneElse(capsule) ? capsule.owner : null }), body);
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

function greet(user, welcome = false) {
  const hour = new Date().getHours();
  const part = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = nameOf(user).split(" ")[0];
  $("greeting").textContent = welcome ? `Welcome, ${first}` : `${part}, ${first}`;
}

/* A new account with nothing sealed and nothing received: show the way in, not a wall of zeroes. */
function onboarding() {
  for (const id of ["stats", "ready-section", "soon-section", "inbox-section", "archive-section"]) $(id).hidden = true;
  $("next-open").textContent = "Nothing sealed yet. Your first letter takes about five minutes.";
  currentUser().then((user) => greet(user, true)).catch(() => {});
  const box = $("welcome");
  const art = el("div", "welcome-art");
  const opens = new Date();
  opens.setFullYear(opens.getFullYear() + 1);
  art.append(envelope({ title: "Me, one year on", status: "sealed", openAt: opens.toISOString() }, {
    to: "Future you", from: "Sealed today",
  }));
  const copy = el("div", "welcome-copy");
  const heading = el("h2", "", "Write to the person you’ll be next year");
  heading.id = "welcome-title";
  const steps = el("ol", "welcome-steps");
  for (const [title, text] of [
    ["Write it", "A letter, a prediction, a song, a photo or a voice memo."],
    ["Pick the day", "Tomorrow, your birthday, or five years from now."],
    ["Wait for the stamp", "Nobody can read it until then, not even you."],
  ]) {
    const item = el("li");
    item.append(el("strong", "", title), el("span", "", text));
    steps.append(item);
  }
  const actions = el("div", "action-row");
  actions.append(link("Write your first capsule", "create.html", "button button-primary"),
    link("See an example", `capsule.html?id=${DEMO_CAPSULE_ID}`, "button button-secondary"));
  const friends = el("p", "welcome-aside");
  friends.append("Writing with someone? ", link("Find your friends", "friends.html"), " and send capsules to each other.");
  copy.append(heading, steps, actions, friends);
  box.append(art, copy);
  box.hidden = false;
  startTicker();
}

async function dashboard() {
  const [mineResult, inboxResult, statsResult] = await Promise.allSettled([
    getServerCapsules(), getServerCapsules("inbox"), requestApi("/me/stats"),
  ]);
  const mine = mineResult.status === "fulfilled" ? mineResult.value : null;
  const inbox = inboxResult.status === "fulfilled"
    ? inboxResult.value.filter((capsule) => ["recipient", "contributor"].includes(capsule.myRole)) : null;
  const records = mine ? [...mine, ...getBrowserCapsules().map(applyLock)] : null;

  if (records && inbox && !records.length && !inbox.length) {
    onboarding();
    return;
  }
  currentUser().then((user) => greet(user)).catch(() => {});

  if (records) {
    // Capsules addressed to me that are ready wait here too, next to my own.
    const readyInbox = (inbox || []).filter((capsule) => capsule.status === "ready" && capsule.myRole === "recipient");
    const ready = [...records.filter((capsule) => capsule.status === "ready"), ...readyInbox].sort(byOpening);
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
    statusSelect.addEventListener("change", () => updateArchive(records));
    if (statsResult.status === "fulfilled" && inbox) statsResult.value.ready = ready.length;
  } else {
    for (const id of ["soon", "archive"]) $(id).textContent = `Couldn’t load your capsules. ${mineResult.reason.message} Reload the page to try again.`;
  }

  if (inbox) {
    showList($("inbox"), inbox, inboxRow,
      emptyState("When a friend sends you a capsule or asks you to add a note, it arrives here.", link("Find friends", "friends.html")));
  } else $("inbox").textContent = `Couldn’t load your inbox. ${inboxResult.reason.message}`;

  if (statsResult.status === "fulfilled") stats(statsResult.value);
  else $("stats").textContent = `Capsule stats are unavailable. ${statsResult.reason.message}`;
  startTicker();
}

if (requireAuth()) dashboard();
