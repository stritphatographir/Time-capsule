import {
  capsuleNumber, currentUser, getCapsule, isApiCapsuleId, loginUrl, openCapsule, saveReflection, submitCapsuleNote, token,
} from "./api.js";
import { DEMO_CAPSULE_ID, getBrowserCapsules, getDemoCapsule, openDemoCapsule } from "./legacy-demo.js";
import { capsuleSocial, mediaGallery, sealedMedia } from "./capsule-social.js";
import { ownerBar } from "./capsule-owner.js";
import { showOnThisDay } from "./on-this-day.js";
import { playSong, songCard, unlockSong } from "./song.js";
import { holdButton, holdToOpen, playDigUp, soundToggle } from "./dig-up.js";
import {
  avatar, button, capsuleColor, capsuleSprite, el, hollowImage, icon, link, LOCALE, nameOf, profileUrl, splitTime, startTicker,
} from "./ui.js";
import "./nav.js";

const stage = document.getElementById("stage");
const historyBox = document.getElementById("history");
const announcer = document.getElementById("capsule-status");

const params = new URLSearchParams(window.location.search);
const capsuleId = params.get("id");
// Re-checked after loading: a stale token is cleared and the page falls back to the public view.
let signedIn = Boolean(token());
const backLink = document.querySelector("#capsule-back");
function syncBackLink() {
  backLink.href = signedIn ? "home.html" : "index.html";
  backLink.textContent = signedIn ? "Back to your capsules" : "Back to Time Capsule";
}
syncBackLink();

// У примеров таймер можно ускорить для показа. Для сохранённых капсул дату проверяет сервер.
const demoSeconds = capsuleId === DEMO_CAPSULE_ID ? 10 : Number(params.get("demo")) || 0;
const demoOpenAt = demoSeconds > 0 && demoSeconds <= 3600
  ? new Date(Date.now() + demoSeconds * 1000).toISOString()
  : null;

let capsule = null;
let me = null;
let timerId = null;

// A bare number is a saved capsule, unless it's an example link (?demo=) or a letter kept in this browser.
const inThisBrowser = demoOpenAt || getBrowserCapsules().some((item) => String(item.id) === capsuleId);
const fetchCapsule = (id) => isApiCapsuleId(id) || (/^[1-9]\d*$/.test(id) && !inThisBrowser) ? getCapsule(id) : getDemoCapsule(id, demoOpenAt);
const breakOpen = (id) => isApiCapsuleId(id) ? openCapsule(id) : openDemoCapsule(id, demoOpenAt);

function formatDate(iso) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function formatDateTime(iso) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${formatDate(iso)}, ${time}`;
}

function recipientsText(count) {
  if (count === 0) return "Only for you";
  return count === 1 ? "Shared with 1 person" : `Shared with ${count} people`;
}

/* Where the page is set: underground down to the fold ("head") or all the way ("page"), or in daylight (null). */
function setScene(stage) {
  if (stage) {
    document.body.dataset.stage = stage;
    document.body.dataset.capsule = capsuleColor(capsule);
  } else {
    delete document.body.dataset.stage;
    delete document.body.dataset.capsule;
  }
  document.body.classList.remove("opened-body");
}

/* The hole in the ground with the capsule in it. */
function hollow() {
  const box = el("div", "hollow");
  box.style.backgroundImage = hollowImage(capsule, capsule.status !== "sealed");
  box.append(capsuleSprite(capsule));
  return box;
}

function showMessage(kind, details) {
  clearInterval(timerId);
  setScene(null);
  stage.replaceChildren();
  historyBox.hidden = true;
  document.title = kind === "loading" ? "Capsule | Time Capsule"
    : kind === "not-found" ? "Capsule not found | Time Capsule" : "Couldn’t load the capsule | Time Capsule";

  const box = el("div", "status-panel");

  if (kind === "loading") {
    box.append(el("p", "loading", "Loading the capsule…"));
  }

  if (kind === "not-found") {
    box.append(el("h1", "", "Capsule not found"),
      el("p", "lede", "This capsule doesn’t exist or isn’t shared with you. Check the link, or log in if it was sent to you."));
    const action = el("a", "button button-secondary", signedIn ? "Go to your capsules" : "Log in");
    action.href = signedIn ? "home.html" : loginUrl();
    box.append(action);
  }

  if (kind === "error") {
    box.append(el("h1", "", "Couldn’t load the capsule"), el("p", "lede", `${details} Check your connection and try again.`));
    const retry = el("button", "button", "Try again");
    retry.addEventListener("click", () => loadCapsule());
    box.append(retry);
  }

  stage.append(box);
}

/* ---------- Shared pieces ---------- */
function buildTitle(className = "capsule-title") {
  const title = el("h1", className, capsule.title);
  title.tabIndex = -1; // чтобы можно было перевести фокус программно
  return title;
}

const isOwner = () => !capsule.myRole || capsule.myRole === "owner";
function author() {
  return capsule.owner && !isOwner() ? nameOf(capsule.owner) : null;
}
const firstName = (user) => nameOf(user).split(" ")[0];
const isMe = (user) => Boolean(me && user && user.username === me.username);
// A friend can be both a recipient and a contributor; myRole then says only "recipient".
const canContribute = () => isOwner() || (capsule.members || []).some((member) => member.role === "contributor" && isMe(member.user));
const apiPath = () => `/capsules/${capsuleNumber(capsule.id)}`;

function metaText() {
  if (capsule.owner) {
    return isOwner() ? `You wrote this on ${formatDate(capsule.createdAt)}.`
      : `From ${nameOf(capsule.owner)}${nameOf(capsule.owner).endsWith(".") ? "" : "."} Written on ${formatDate(capsule.createdAt)}.`;
  }
  const count = capsule.recipientCount || 0;
  let recipients = recipientsText(count);
  if (isApiCapsuleId(capsuleId)) {
    recipients = count === 0 ? "No recipients added" : `${count} recipient${count === 1 ? "" : "s"}`;
  }
  return `${recipients}. Written on ${formatDate(capsule.createdAt)}.`;
}

function noteCountText(count) {
  if (!count) return "No notes inside yet";
  return count === 1 ? "1 note inside" : `${count} notes inside`;
}

const ROLE_LABELS = { owner: "Sealed it", recipient: "Recipient", contributor: "Contributor" };
function members() {
  const people = (capsule.members || []).filter((member) => member.user)
    .map((member) => [member.user, member.role]);
  if (capsule.owner) people.unshift([capsule.owner, "owner"]);
  if (people.length < 2) return null;
  const section = el("section", "side-block member-block");
  const list = el("ul", "member-list");
  for (const [user, role] of people) {
    const item = el("li", "member");
    const name = signedIn ? link(nameOf(user), profileUrl(user), "member-name") : el("span", "member-name", nameOf(user));
    const names = el("span", "member-names");
    names.append(name, el("span", `member-role is-${role}`, isMe(user) ? `${ROLE_LABELS[role]} (you)` : ROLE_LABELS[role]));
    item.append(avatar(user, "sm"), names);
    list.append(item);
  }
  section.append(el("h2", "", "Who’s in on it"), list);
  return section;
}

/* ---------- Sealed ---------- */
function buildCountdown(openAt) {
  const wrap = el("div", "countdown");
  wrap.dataset.openAt = openAt;
  wrap.setAttribute("role", "timer");
  wrap.setAttribute("aria-label", "Time until it opens");
  wrap.setAttribute("aria-live", "off");

  [["days", "days"], ["hours", "hours"], ["minutes", "min"], ["seconds", "sec"]].forEach(([unit, caption]) => {
    const part = el("div", "countdown-part");
    const value = el("span", "countdown-value", "0");
    value.dataset.unit = unit;
    part.append(value, el("span", "countdown-unit", caption));
    wrap.append(part);
  });

  updateCountdown(wrap);
  return wrap;
}

function updateCountdown(wrap) {
  const left = new Date(wrap.dataset.openAt).getTime() - Date.now();
  const time = splitTime(left);

  wrap.querySelectorAll(".countdown-value").forEach((node) => {
    const n = time[node.dataset.unit];
    const value = node.dataset.unit === "days" ? n.toLocaleString(LOCALE) : String(n).padStart(2, "0");
    if (node.textContent !== value) node.textContent = value;
  });
  wrap.classList.toggle("has-long-days", String(time.days).length > 3);

  return left;
}

async function tick() {
  const wrap = document.querySelector(".countdown");
  if (!wrap) return;

  if (updateCountdown(wrap) <= 0) {
    clearInterval(timerId);
    await loadCapsule(true);
  }
}

function buildNoteForm() {
  const section = el("section", "side-block");
  const heading = el("h2", "", "Notes inside");
  const count = el("p", "field-hint", noteCountText(capsule.noteCount || 0));
  section.append(heading, count);
  if (capsule.noteCount >= 20 || !canContribute()) return section;

  const details = el("details", "note-composer");
  const summary = el("summary", "button button-secondary");
  summary.append(icon("note"), "Tuck in a note");
  details.append(summary);
  const form = el("form", "note-slip stack");
  form.append(el("p", "field-hint", "Your note stays sealed until the capsule opens."));
  const signature = el("input");
  signature.type = "text";
  signature.id = "note-signature";
  signature.maxLength = 80;
  signature.required = true;
  const text = el("textarea");
  text.id = "note-text";
  text.className = "handwritten";
  text.maxLength = 600;
  text.required = true;
  for (const [input, caption] of [[text, "Your note"], [signature, "Sign your name"]]) {
    const label = el("label", "", caption);
    label.htmlFor = input.id;
    const wrap = el("div", "field");
    wrap.append(label, input);
    form.append(wrap);
  }
  const submit = el("button", "button", "Seal this note");
  submit.type = "submit";
  const feedback = el("p", "status-line");
  feedback.setAttribute("role", "status");
  form.append(submit);
  details.append(form);
  section.append(details, feedback);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const result = await submitCapsuleNote(capsule.id, signature.value.trim(), text.value.trim());
      capsule.noteCount = result.noteCount;
      count.textContent = noteCountText(result.noteCount);
      feedback.textContent = "Your note is sealed inside.";
      form.reset();
      details.open = false;
      details.hidden = result.noteCount >= 20;
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  return section;
}

function ownerTools(state) {
  if (!signedIn || capsule.myRole !== "owner" || !isApiCapsuleId(capsule.id)) return null;
  return ownerBar(capsule, {
    state,
    onSaved(updated) {
      capsule = { ...capsule, ...updated };
      render();
    },
  });
}

function renderSealed() {
  setScene("head");
  const page = el("article", "capsule-sealed");
  const zone = el("header", "capsule-zone on-field");
  const words = el("div");
  words.append(buildTitle(), el("p", "capsule-meta", metaText()));
  if (capsule.openAt) {
    words.append(buildCountdown(capsule.openAt), el("p", "opens-on", `Opens ${formatDateTime(capsule.openAt)}`));
  } else {
    words.append(el("p", "mystery-line", "Opens on a secret date"),
      el("p", "", "Only the person who sealed it knows when."),
      button("Check if it’s ready", () => loadCapsule()));
  }
  if (capsule.demo) words.append(el("p", "demo-note", "This example opens when the countdown ends."));
  zone.append(hollow(), words);
  page.append(zone);
  const tools = ownerTools("sealed");
  if (tools) page.append(tools);
  const extras = el("div", "sealed-extras");
  const crew = members();
  if (crew) extras.append(crew);
  if (isApiCapsuleId(capsule.id)) {
    extras.append(buildNoteForm());
    if (capsule.mediaCount !== undefined) extras.append(sealedMedia(capsule, apiPath(), canContribute()));
  }
  page.append(extras);
  stage.append(page);
  startTicker();
  // Если часы в браузере спешат, дадим серверу пять секунд перед следующей проверкой.
  const pastLocalDeadline = Date.parse(capsule.openAt) <= Date.now();
  if (capsule.openAt) timerId = setInterval(tick, pastLocalDeadline ? 5000 : 1000);
}

/* ---------- Ready: dig it up ---------- */
function renderReady({ replay = false } = {}) {
  setScene("page");
  const section = el("section", "dig-stage");
  section.setAttribute("aria-labelledby", "stage-title");
  const title = buildTitle("stage-title");
  title.id = "stage-title";
  const hole = hollow();
  hole.prepend(el("div", "hollow-glow"));
  section.append(title, el("p", "", [metaText(), capsule.noteCount ? `${noteCountText(capsule.noteCount)}.` : ""].join(" ").trim()), hole);

  const canOpen = replay || !capsule.myRole || ["owner", "recipient"].includes(capsule.myRole);
  const error = el("p", "field-error stage-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  if (canOpen) {
    const control = holdButton();
    for (const target of [control, hole]) {
      for (const type of ["pointerdown", "pointerup", "keydown"]) target.addEventListener(type, unlockSong);
    }
    const hint = el("p", "stage-hint", "Hold the button or the capsule.");
    section.append(control, hint, error, soundToggle());
    const hold = holdToOpen({ control, hollow: hole, hint, async onOpen() {
      error.hidden = true;
      const opening = replay ? Promise.resolve(capsule) : breakOpen(capsule.id);
      try {
        capsule = await playDigUp({ stage: section, opening, reveal: (opened) => {
          capsule = opened;
          return renderOpened(true);
        } });
        announcer.textContent = "The capsule is open. The letter is below.";
      } catch (failure) {
        error.textContent = `It didn’t open. ${failure.message}`;
        error.hidden = false;
        hold.reset();
      }
    } });
  } else {
    section.append(el("p", "stage-hint", "Only the person who sealed it or a recipient can open it. Check back soon."));
  }
  stage.append(section);
  const tools = replay ? null : ownerTools("ready");
  if (tools) stage.append(tools);
}

/* ---------- Opened ---------- */
function elapsedText(from, to) {
  const ms = Date.parse(to) - Date.parse(from);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const units = [[31557600000, "year"], [2629800000, "month"], [86400000, "day"], [3600000, "hour"], [60000, "minute"]];
  for (const [size, name] of units) {
    const n = Math.floor(ms / size);
    if (n >= 1) return `${n} ${name}${n === 1 ? "" : "s"}`;
  }
  return "moments";
}

function openedLine() {
  const when = capsule.openedAt || capsule.openAt;
  if (!when) return "Opened.";
  const gap = elapsedText(capsule.createdAt, when);
  const who = author() ? `${author()} wrote it` : "you wrote it";
  return gap ? `Opened ${formatDate(when)}, ${gap} after ${who}.` : `Opened ${formatDate(when)}.`;
}

function downloadKeepsake() {
  const parts = [
    capsule.title,
    `Written on ${formatDate(capsule.createdAt)}`,
    capsule.openedAt ? `Opened on ${formatDate(capsule.openedAt)}` : `Opening date: ${formatDate(capsule.openAt)}`,
    capsule.message,
  ];
  if (capsule.song) parts.push(`Soundtrack\n${capsule.song.title} - ${capsule.song.artist}`);
  if (capsule.prediction) parts.push(`My prediction\n${capsule.prediction}`);
  if (capsule.reflection) parts.push(`My reflection\n${capsule.reflection}`);
  if (capsule.notes?.length) {
    parts.push("Notes from friends");
    for (const note of capsule.notes) parts.push(`${note.text}\nSigned by ${note.signature}`);
  }
  const url = URL.createObjectURL(new Blob([parts.join("\n\n") + "\n"], { type: "text/plain;charset=utf-8" }));
  const anchor = el("a");
  anchor.href = url;
  const filename = capsule.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 80);
  anchor.download = `Time Capsule - ${filename}.txt`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildReflection() {
  const section = el("section", "looking-back");
  section.id = "looking-back";
  section.append(el("h2", "", "Then and now"));
  const pair = el("div", "then-now");
  if (capsule.prediction) {
    const then = el("div", "then-card");
    const predicted = author() ? `What ${firstName(capsule.owner)} predicted` : "What you predicted";
    then.append(el("h3", "", predicted), el("p", "handwritten", capsule.prediction));
    pair.append(then);
  }
  const now = el("div", "now-card");
  const label = el("h3", "", "What happened");
  const saved = el("p", "handwritten", capsule.reflection || "");
  const empty = el("p", "field-hint", "Nothing written yet.");
  const details = el("details", "note-composer");
  const toggle = el("summary", "text-button");
  const form = el("form", "stack");
  const input = el("textarea");
  input.id = "reflection";
  input.className = "handwritten";
  input.required = true;
  input.maxLength = 1500;
  const prompt = el("label", "", "What do you want to remember about today?");
  prompt.htmlFor = input.id;
  const submit = el("button", "button", "Save reflection");
  submit.type = "submit";
  const feedback = el("p", "status-line");
  feedback.setAttribute("role", "status");

  function showSaved() {
    saved.hidden = !capsule.reflection;
    empty.hidden = Boolean(capsule.reflection);
    saved.textContent = capsule.reflection || "";
    input.value = saved.textContent;
    toggle.textContent = capsule.reflection ? "Edit reflection" : "Write what happened";
  }
  showSaved();
  input.addEventListener("input", () => input.setCustomValidity(""));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!input.value.trim()) {
      input.setCustomValidity("Write a few words before saving.");
      input.reportValidity();
      return;
    }
    submit.disabled = true;
    input.readOnly = true;
    feedback.textContent = "Saving reflection…";
    try {
      const result = await saveReflection(capsule.id, input.value.trim());
      capsule.reflection = result.reflection;
      showSaved();
      details.open = false;
      toggle.focus();
      feedback.textContent = "Reflection saved.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
      input.readOnly = false;
    }
  });
  form.append(prompt, input, submit);
  details.append(toggle, form);
  now.append(label, saved, empty);
  if (signedIn && isOwner()) now.append(details, feedback);
  pair.append(now);
  section.append(pair);
  return section;
}

function buildNotes() {
  const notes = el("section", "notes");
  notes.append(el("h2", "", "Notes tucked inside"));
  const slips = el("div", "slips");
  for (const note of capsule.notes) {
    const quote = el("blockquote", "slip");
    quote.append(el("p", "handwritten", note.text), el("footer", "", note.signature));
    slips.append(quote);
  }
  notes.append(slips);
  return notes;
}

function renderOpened(justOpened) {
  clearInterval(timerId);
  stage.replaceChildren();
  const items = [];
  const page = el("article", "capsule-opened");

  setScene(null);
  document.body.classList.add("opened-body");
  const head = el("header", "opened-zone");
  const words = el("div");
  const title = buildTitle();
  const by = el("p", "capsule-meta");
  words.append(title, el("p", "opened-line", openedLine()));
  if (capsule.owner && !isOwner()) {
    // Signed-out readers of a public capsule would only hit a login wall, so the name is plain text.
    const name = signedIn ? link(nameOf(capsule.owner), profileUrl(capsule.owner)) : el("strong", "", nameOf(capsule.owner));
    // "Amir T." already ends the sentence.
    const stop = nameOf(capsule.owner).endsWith(".") ? "" : ".";
    by.append("From ", name, `${stop} Written on ${formatDate(capsule.createdAt)}.`);
    words.append(by);
  } else if (!capsule.owner) {
    by.textContent = metaText();
    words.append(by);
  }
  const tools = el("div", "opened-tools");
  const replay = button("Replay opening", () => replayOpening(), "text-button");
  const download = el("button", "text-button keepsake");
  download.type = "button";
  download.append(icon("download"), "Download keepsake");
  download.addEventListener("click", downloadKeepsake);
  tools.append(replay, download);
  words.append(tools);
  head.append(words, capsuleSprite(capsule, { empty: true, className: "opened-art" }));
  page.append(head);
  const letter = el("div", "letter-sheet");
  const body = el("div", "letter");
  (capsule.message || "").split(/\n+/).forEach((line) => body.append(el("p", "", line)));
  letter.append(body);
  page.append(letter);

  if (capsule.song) {
    const song = songCard(capsule.song, { offer: justOpened });
    items.push(song);
    page.append(song);
  }
  if (capsule.media?.length) {
    const gallery = mediaGallery(capsule.media);
    items.push(gallery);
    page.append(gallery);
  }
  if (capsule.notes?.length) {
    const notes = buildNotes();
    items.push(notes);
    page.append(notes);
  }
  if (capsule.prediction || capsule.reflection || (signedIn && isApiCapsuleId(capsule.id) && isOwner())) {
    const reflection = buildReflection();
    items.push(reflection);
    page.append(reflection);
  }
  if (isApiCapsuleId(capsule.id)) {
    if (signedIn) {
      const social = capsuleSocial(capsule, apiPath());
      items.push(social);
      page.append(social);
    } else {
      const signIn = el("a", "button button-secondary sign-in-prompt", "Log in to react or comment");
      signIn.href = loginUrl();
      items.push(signIn);
      page.append(signIn);
    }
  }
  const owner = ownerTools("opened");
  if (owner) {
    page.append(owner);
    items.push(owner);
  }
  stage.append(page);
  if (!justOpened) title.focus({ preventScroll: true });
  // "On this day" belongs to the opened letter; while sealed it would only distract.
  if (capsule.openAt) showOnThisDay(historyBox, capsule.openAt);

  return {
    root: page,
    letter,
    items,
    after() {
      title.focus({ preventScroll: true });
      if (capsule.song) playSong(capsule.song);
    },
  };
}

function replayOpening() {
  clearInterval(timerId);
  stage.replaceChildren();
  historyBox.hidden = true;
  window.scrollTo({ top: 0, behavior: "instant" });
  renderReady({ replay: true });
  stage.querySelector(".hold-button")?.focus();
}

function render() {
  clearInterval(timerId);
  stage.replaceChildren();
  document.title = `${capsule.title} | Time Capsule`;

  if (capsule.status === "opened") {
    renderOpened(false);
  } else {
    historyBox.hidden = true;
    if (capsule.status === "ready") renderReady();
    else renderSealed();
  }
}

async function loadCapsule(silent = false) {
  if (!capsuleId) {
    showMessage("not-found");
    return;
  }

  if (!silent) showMessage("loading");

  try {
    const [result, user] = await Promise.all([fetchCapsule(capsuleId), signedIn ? currentUser().catch(() => null) : null]);
    me = user;
    signedIn = Boolean(token());
    syncBackLink();
    if (!result) {
      showMessage("not-found");
      return;
    }
    if (silent && result.status === capsule.status) {
      // This clock runs ahead of the server's: ask again later and leave any half-written note alone.
      timerId = setInterval(tick, 5000);
      return;
    }
    capsule = result;
    render();
  } catch (error) {
    if (silent) timerId = setInterval(tick, 5000);
    else showMessage("error", error.message);
  }
}

loadCapsule();
