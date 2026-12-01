import { applyLock, getBrowserCapsules, getServerCapsules, requestApi, requireAuth } from "./api.js";
import { capsuleRow, el, showList } from "./ui.js";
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
const localRow = (capsule) => String(capsule.id).startsWith("api:")
  ? capsuleRow(capsule) : capsuleRow(capsule, `capsule.html?id=${encodeURIComponent(capsule.id)}`);

function showArchive(records) {
  const search = archiveQuery.value.trim().toLowerCase();
  const status = archiveStatus.value;
  const filtered = records.filter((capsule) => capsule.title.toLowerCase().includes(search)
    && (!status || capsule.status === status));
  const empty = records.length ? "No capsules match these filters." : "Your sealed and opened capsules will appear here.";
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

function dashboard() {
  getServerCapsules().then((mine) => {
    const records = [...mine, ...getBrowserCapsules().map(applyLock)];
    showList($("ready"), records.filter((capsule) => capsule.status === "ready").sort(byOpening), localRow, "Nothing is ready to open.");
    showList($("soon"), records.filter((capsule) => capsule.status === "sealed" && capsule.openAt)
      .sort(byOpening).slice(0, 4), localRow, "No upcoming opening dates.");
    showArchive(records);
    archiveQuery.addEventListener("input", () => updateArchive(records));
    archiveStatus.addEventListener("change", () => updateArchive(records));
  }).catch((error) => {
    for (const id of ["ready", "soon", "archive"]) $(id).textContent = `Couldn’t load your capsules. ${error.message}`;
  });

  getServerCapsules("inbox").then((records) => {
    showList($("inbox"), records.filter((capsule) => ["recipient", "contributor"].includes(capsule.myRole)),
      capsuleRowForInbox, "Capsules friends send you or invite you to fill will appear here.");
  }).catch((error) => { $("inbox").textContent = `Couldn’t load your inbox. ${error.message}`; });

  requestApi("/me/stats").then((stats) => {
    for (const [key, label] of [["sealed", "Sealed"], ["ready", "Ready"], ["opened", "Opened"], ["inbox", "In inbox"], ["friends", "Friends"]]) {
      const item = el("div");
      item.append(el("strong", "", stats[key]), el("span", "", label));
      $("stats").append(item);
    }
  }).catch((error) => { $("stats").textContent = `Capsule stats are unavailable. ${error.message}`; });
}

function capsuleRowForInbox(capsule) {
  const row = capsuleRow(capsule);
  row.append(el("small", "field-hint", capsule.myRole === "contributor" ? "Contributor" : "Recipient"));
  return row;
}

if (requireAuth()) dashboard();
