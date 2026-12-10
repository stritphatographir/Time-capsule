import { currentUser, getServerCapsules, requestApi, requireAuth } from "./api.js";
import { applyLock, DEMO_CAPSULE_ID, getBrowserCapsules } from "./legacy-demo.js";
import {
  avatar, capsuleCard, capsuleColor, capsulePicture, capsuleRow, capsuleUrl, countdownText, dateLabel, el, emptyState, link, nameOf, showList,
  startTicker,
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
const STATUS = { sealed: "Sealed", ready: "Ready to open", opened: "Opened" };
function archiveRow(capsule) {
  const meta = capsule.status === "opened" ? `Opened ${dateLabel(capsule.openedAt || capsule.openAt)}`
    : capsule.openAt ? `Opens ${dateLabel(capsule.openAt)}` : "Opening date is a secret";
  return capsuleRow(capsule, { href: hrefFor(capsule), meta, when: el("p", "row-when", STATUS[capsule.status]) });
}
const fromSomeoneElse = (capsule) => capsule.owner && capsule.myRole && capsule.myRole !== "owner";
const SEALED_LIMIT = 7;

function showArchive(records, announce = false) {
  const search = archiveQuery.value.trim().toLowerCase();
  const status = statusSelect.value;
  const filtered = records.filter((capsule) => capsule.title.toLowerCase().includes(search)
    && (!status || capsule.status === status));
  const empty = records.length
    ? "No capsules match. Clear the search or pick another status."
    : emptyState("Every capsule you seal lands here, sealed or opened.", link("Start your first capsule", "create.html"));
  $("archive-filters").hidden = !records.length;
  showList(archive, filtered, archiveRow, empty);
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
  card.dataset.capsule = capsuleColor(capsule);
  const body = el("div", "ready-body");
  const title = el("h3", "", capsule.title);
  body.append(title);
  if (fromSomeoneElse(capsule)) {
    const from = el("p", "ready-from");
    from.append(avatar(capsule.owner, "sm"), "From ", el("strong", "", nameOf(capsule.owner)));
    body.append(from);
  }
  body.append(el("p", "", `Sealed ${dateLabel(capsule.createdAt)}.`),
    link("Dig it up", hrefFor(capsule), "button button-primary"));
  card.append(capsulePicture(capsule), body);
  return card;
}

function sealedCard(capsule) {
  return capsuleCard(capsule, { href: hrefFor(capsule), from: fromSomeoneElse(capsule) ? capsule.owner : null });
}

/* A short grid ends with an empty hole, waiting for the next capsule. */
function emptyHollow() {
  const card = el("article", "capsule-card");
  card.dataset.capsule = "red";
  const img = el("img");
  img.alt = "";
  img.width = img.height = 640;
  img.src = "img/scene/hole-red.webp";
  const words = el("div", "capsule-card-words");
  const title = el("h3");
  title.append(link("Start another", "create.html"));
  words.append(title, el("p", "capsule-card-when", "There’s room for one more."));
  card.append(img, words);
  return card;
}

function inboxRow(capsule) {
  const when = el("p", "row-when");
  if (capsule.status === "opened") when.textContent = `Opened ${dateLabel(capsule.openedAt)}`;
  else if (capsule.status === "ready") when.textContent = "Ready to open";
  else if (!capsule.openAt) when.textContent = "Opening date is a secret";
  else {
    when.dataset.countdown = capsule.openAt;
    when.textContent = countdownText(capsule.openAt);
  }
  const role = capsule.myRole === "contributor" ? "asked you to add a note" : "sent you this";
  return capsuleRow(capsule, { href: hrefFor(capsule), meta: `${nameOf(capsule.owner)} ${role}`, when });
}

function stats(data) {
  const items = [["sealed", "Sealed"], ["ready", "Ready"], ["opened", "Opened"], ["inbox", "In your inbox"], ["friends", "Friends"]];
  $("stats").replaceChildren(...items.map(([key, label]) => {
    const item = el("div", "stat");
    item.append(el("dt", "", label), el("dd", "", data[key] ?? 0));
    return item;
  }));
  $("stats").hidden = false;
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
  const part = hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = nameOf(user).split(" ")[0];
  $("greeting").textContent = welcome ? `Welcome, ${first}` : `${part}, ${first}`;
}

/* A new account with nothing sealed and nothing received: show the way in, not a wall of zeroes. */
function onboarding() {
  $("next-open").textContent = "Nothing sealed yet.";
  currentUser().then((user) => greet(user, true)).catch(() => {});
  const box = $("welcome");
  const art = el("div", "welcome-art");
  const copy = el("div", "welcome-copy");
  const heading = el("h2", "", "Write to the person you’ll be next year");
  heading.id = "welcome-title";
  const steps = el("ol", "welcome-steps");
  for (const [title, text] of [
    ["Write it", "A letter, a prediction, a song, a photo or a voice memo."],
    ["Pick the day", "Tomorrow, your birthday, or five years from now."],
    ["Wait", "Nobody can read it until then, not even you."],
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

async function load() {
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
    showList($("soon"), sealed.slice(0, SEALED_LIMIT), sealedCard,
      emptyState("Nothing is sealed. Write a letter and it waits here until its day.", link("Start a capsule", "create.html")));
    if (sealed.length && sealed.length < 4) $("soon").append(emptyHollow());
    if (sealed.length > SEALED_LIMIT) {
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
  // Everything filled in while hidden and appears at once, so nothing jumps as it arrives.
  $("dashboard").hidden = false;
  startTicker();
  if (location.hash) $(location.hash.slice(1))?.scrollIntoView();
}

if (requireAuth()) load().finally(() => $("home-loading").remove());
