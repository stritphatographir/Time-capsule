import {
  currentUser, getCapsule, isApiCapsuleId, loginUrl, openCapsule, saveReflection, searchSongsOnServer, songStoreUrl,
  submitCapsuleNote, token,
} from "./api.js";
import { DEMO_CAPSULE_ID, getDemoCapsule, openDemoCapsule } from "./legacy-demo.js";
import { capsuleSocial, mediaGallery, sealedMedia } from "./capsule-social.js";
import { ownerBar } from "./capsule-owner.js";
import { holdToBreak, playBreak, soundToggle, waxSeal } from "./seal-break.js";
import {
  avatar, button, el, envelope, icon, link, nameOf, postmarkDate, profileUrl, splitTime, stamp, startTicker,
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
let historyLoadedFor = null;

const fetchCapsule = (id) => isApiCapsuleId(id) || /^[1-9]\d*$/.test(id) ? getCapsule(id) : getDemoCapsule(id, demoOpenAt);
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

function showMessage(kind, details) {
  clearInterval(timerId);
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

// "You and Dana K.", "You, Dana and 2 others"
function listNames(names) {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} others`] : names;
  return new Intl.ListFormat("en", { type: "conjunction" }).format(shown);
}

/** Who the envelope is addressed to: its recipients, or the writer's future self. */
function addressee(current) {
  const recipients = (current.members || []).filter((member) => member.role === "recipient" && member.user);
  if (recipients.length) {
    const names = recipients.map((member) => (isMe(member.user) ? "You" : nameOf(member.user)));
    const you = names.indexOf("You");
    if (you > 0) names.unshift(...names.splice(you, 1));
    return listNames(names);
  }
  if (current.myRole === "recipient") return "You";
  if (current.owner && !isOwner()) return `Future ${firstName(current.owner)}`;
  return "Future you";
}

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

function envelopeFor(current) {
  const to = addressee(current);
  const from = author() ? `From ${author()}` : `Sealed ${postmarkDate(current.createdAt)}`;
  const box = envelope(current, { to, from, greeting: author() ? "Dear friend," : "Dear future me," });
  box.querySelector(".env-flap").append(waxSeal());
  return box;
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
  wrap.setAttribute("aria-label", "Time until you can break the seal");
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
    const value = node.dataset.unit === "days" ? n.toLocaleString() : String(n).padStart(2, "0");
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
  if (capsule.noteCount >= 20 || (capsule.myRole && !["owner", "contributor"].includes(capsule.myRole))) return section;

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

function capsuleHead(kicker) {
  const head = el("header", "capsule-head");
  if (kicker) head.append(el("p", "capsule-kicker", kicker));
  head.append(buildTitle(), el("p", "capsule-meta", metaText()));
  return head;
}

function ownerTools(state) {
  if (!signedIn || capsule.myRole !== "owner" || !isApiCapsuleId(capsule.id)) return null;
  return ownerBar(capsule, {
    state,
    onSaved(updated) {
      capsule = { ...capsule, ...updated };
      render();
    },
    onVisibility(visibility) {
      capsule.visibility = visibility;
    },
  });
}

function renderSealed() {
  const page = el("article", "capsule-sealed");
  page.append(capsuleHead(author() ? `Sent by ${author()}` : "Sealed"));
  const tools = ownerTools("sealed");
  if (tools) page.append(tools);
  const layout = el("div", "sealed-layout");
  const art = el("div", "sealed-art");
  art.append(envelopeFor(capsule));
  const side = el("div", "sealed-side");
  if (capsule.openAt) {
    side.append(el("p", "side-label", "Opens in"), buildCountdown(capsule.openAt),
      el("p", "opens-on", `On ${formatDateTime(capsule.openAt)}`));
  } else {
    side.append(el("p", "side-label", "Opens"), el("p", "mystery-line", "On a secret date"),
      el("p", "opens-on", "Only the person who sealed it knows when."),
      button("Check if it’s ready", () => loadCapsule()));
  }
  if (capsule.demo) side.append(el("p", "demo-note", "This example opens when the countdown ends."));
  const crew = members();
  if (crew) side.append(crew);
  if (isApiCapsuleId(capsule.id)) {
    side.append(buildNoteForm());
    if (capsule.mediaCount !== undefined) side.append(sealedMedia(capsule, `/capsules/${capsule.id.slice(4)}`));
  }
  layout.append(art, side);
  page.append(layout);
  stage.append(page);
  startTicker();
  // Если часы в браузере спешат, дадим серверу пять секунд перед следующей проверкой.
  const pastLocalDeadline = Date.parse(capsule.openAt) <= Date.now();
  if (capsule.openAt) timerId = setInterval(tick, pastLocalDeadline ? 5000 : 1000);
}

/* ---------- Ready: the stage for breaking the seal ---------- */
function breakButton() {
  const control = el("button", "break-button");
  control.type = "button";
  const ring = el("span", "hold-ring");
  ring.setAttribute("aria-hidden", "true");
  control.append(ring, el("span", "break-label", "Break the seal"));
  return control;
}

function renderReady({ replay = false } = {}) {
  const section = el("section", "seal-stage");
  section.setAttribute("aria-labelledby", "stage-title");
  const kicker = author() ? `From ${author()}, sealed ${formatDate(capsule.createdAt)}` : `Sealed ${formatDate(capsule.createdAt)}`;
  const title = buildTitle("stage-title");
  title.id = "stage-title";
  section.append(el("p", "stage-kicker", kicker), title);
  const art = el("div", "stage-envelope");
  art.append(envelopeFor({ ...capsule, status: "ready" }));
  section.append(art);
  if (capsule.noteCount) section.append(el("p", "stage-note", noteCountText(capsule.noteCount)));

  const canOpen = replay || !capsule.myRole || ["owner", "recipient"].includes(capsule.myRole);
  const error = el("p", "field-error stage-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  if (canOpen) {
    const control = breakButton();
    if (capsule.song) {
      // Fetch the preview link now, so the player already has a source when the press unlocks it.
      resolvePreview(capsule.song).then((url) => {
        if (url && !songPlayer.src) songPlayer.src = url;
      });
      control.addEventListener("pointerdown", unlockSong);
      control.addEventListener("keydown", unlockSong);
    }
    const hint = el("p", "stage-hint", "Press and hold, or press twice.");
    const tools = el("div", "stage-tools");
    tools.append(soundToggle());
    section.append(control, hint, error, tools);
    const hold = holdToBreak(control, hint, async () => {
      error.hidden = true;
      const opening = replay ? Promise.resolve(capsule) : breakOpen(capsule.id);
      try {
        capsule = await playBreak({ stage: section, opening, preview: letterPreview, reveal: (opened) => {
          capsule = opened;
          return renderOpened(true);
        } });
        announcer.textContent = "The seal is broken. The letter is open.";
      } catch (failure) {
        error.textContent = `The seal didn’t break. ${failure.message}`;
        error.hidden = false;
        hold.reset();
      }
    });
  } else {
    section.append(el("p", "stage-hint", "Only the person who sealed it or a recipient can break the seal. Check back soon."));
  }
  stage.append(section);
  const tools = replay ? null : ownerTools("ready");
  if (tools) stage.append(tools);
}

// While the letter slides out it already shows the opening words.
function letterPreview(opened, sheet) {
  if (!sheet || !opened?.message) return;
  const first = opened.message.split(/\n+/).slice(0, 3).join(" ");
  sheet.replaceChildren(el("p", "env-letter-title", opened.title), el("p", "", first));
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

const songPlayer = el("audio");
songPlayer.preload = "auto";
let songUnlocked = false;

// Songs saved without a preview link (older capsules, demo data) get one from the iTunes search.
function resolvePreview(song) {
  if (!song) return Promise.resolve(null);
  if (song.previewUrl) return Promise.resolve(song.previewUrl);
  if (!song.lookup) {
    song.lookup = searchSongsOnServer(`${song.title} ${song.artist}`)
      .then((results) => (Array.isArray(results) ? results.find((r) => r.previewUrl)?.previewUrl : null) || null)
      .catch(() => null);
  }
  return song.lookup;
}

// Safari and mobile browsers only allow sound that starts inside a user gesture.
// A muted play-and-pause during the press unlocks the player for the reveal.
function unlockSong() {
  if (songUnlocked || !capsule?.song) return;
  songUnlocked = true;
  resolvePreview(capsule.song).then((url) => {
    if (url && !songPlayer.src) songPlayer.src = url;
  });
  songPlayer.muted = true;
  const attempt = songPlayer.play();
  const restore = () => {
    songPlayer.pause();
    songPlayer.currentTime = 0;
    songPlayer.muted = false;
  };
  if (attempt?.then) attempt.then(restore, restore);
  else restore();
}

function buildSong(song) {
  const box = el("div", "song-card");

  if (song.artwork) {
    const art = el("img");
    art.src = song.artwork;
    art.alt = "";
    art.width = 72;
    art.height = 72;
    box.append(art);
  } else box.append(el("span", "song-art-fallback", "♪"));

  const info = el("div", "selected-info");
  info.append(el("p", "song-kicker", "The soundtrack"), el("p", "song-name", song.title), el("p", "song-artist", song.artist));

  // One shared player: it was unlocked during the press on "Break the seal",
  // so the browser lets it start with sound once the letter is out.
  const audio = songPlayer;
  audio.controls = true;
  audio.hidden = !song.previewUrl;
  info.append(audio);
  resolvePreview(song).then((url) => {
    if (!url) return;
    if (audio.src !== url) audio.src = url;
    audio.hidden = false;
  });

  const storeUrl = songStoreUrl(song);
  if (storeUrl) {
    const credit = el("p", "field-hint", "Preview courtesy of iTunes. ");
    const store = el("a", "", "Open in Apple Music");
    store.href = storeUrl;
    store.target = "_blank";
    store.rel = "noopener";
    credit.append(store);
    info.append(credit);
  }

  box.append(info);
  return { box, audio };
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

  const head = el("header", "opened-head");
  const stampBox = el("div", "opened-stamp");
  const mark = stamp({ ...capsule, status: "opened" }, { href: null, size: "sm", from: null });
  if (justOpened) mark.classList.add("is-cancelling");
  stampBox.append(mark);
  const words = el("div", "opened-words");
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
  head.append(stampBox, words, tools);
  page.append(head);
  const owner = ownerTools("opened");
  if (owner) {
    page.append(owner);
    items.push(owner);
  }

  const letter = el("div", "letter-sheet");
  const body = el("div", "letter");
  (capsule.message || "").split(/\n+/).forEach((line) => body.append(el("p", "", line)));
  letter.append(body);
  page.append(letter);

  let audio = null;
  if (capsule.song) {
    const song = buildSong(capsule.song);
    audio = song.audio;
    if (justOpened && audio) {
      const play = button("Play the song", () => audio.play().catch(() => {}), "button button-primary play-offer");
      audio.addEventListener("play", () => play.remove(), { once: true });
      song.box.append(play);
    }
    song.box.classList.add("reveal-item");
    items.push(song.box);
    page.append(song.box);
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
      const social = capsuleSocial(capsule, `/capsules/${capsule.id.slice(4)}`);
      items.push(social);
      page.append(social);
    } else {
      const signIn = el("a", "button button-secondary sign-in-prompt", "Log in to react or comment");
      signIn.href = loginUrl();
      items.push(signIn);
      page.append(signIn);
    }
  }
  stage.append(page);
  if (!justOpened) title.focus({ preventScroll: true });
  // "On this day" belongs to the opened letter; while sealed it would only distract.
  if (capsule.openAt) loadHistory();

  return {
    root: page,
    letter,
    title: words,
    items: [stampBox, tools, ...items],
    after() {
      title.focus({ preventScroll: true });
      // При повторном просмотре песню запускает сам читатель.
      if (audio && capsule.song) {
        resolvePreview(capsule.song).then((url) => {
          if (!url) return;
          if (!audio.src) audio.src = url;
          audio.play().catch(() => {});
        });
      }
    },
  };
}

function replayOpening() {
  clearInterval(timerId);
  stage.replaceChildren();
  historyBox.hidden = true;
  window.scrollTo({ top: 0, behavior: "instant" });
  renderReady({ replay: true });
  stage.querySelector(".break-button")?.focus();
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

function formatYear(year) {
  return year < 0 ? `${Math.abs(year)} BC` : String(year);
}

// Берём события с равными интервалами по списку, от самого раннего до самого позднего.
function pickEvents(events) {
  const sorted = [...events].sort((a, b) => a.year - b.year);
  if (sorted.length <= 4) return sorted;
  return [0, 1, 2, 3].map((i) => sorted[Math.floor((i * (sorted.length - 1)) / 3)]);
}

function buildEvent(event) {
  const item = el("li", "history-item");
  item.append(el("span", "history-year", formatYear(event.year)));

  const text = el("div");
  text.append(el("p", "history-text", event.text));

  const page = event.pages && event.pages[0];
  const url = page && page.content_urls && page.content_urls.desktop && page.content_urls.desktop.page;
  if (url && url.startsWith("https://en.wikipedia.org/")) {
    const anchor = el("a", "", "Read on Wikipedia");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener";
    text.append(anchor);
  }

  item.append(text);
  return item;
}

async function loadHistory() {
  const date = new Date(capsule.openAt);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const key = `${month}-${day}`;

  if (historyLoadedFor === key) {
    historyBox.hidden = false;
    return;
  }
  historyLoadedFor = key;

  const dayLabel = date.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  historyBox.hidden = false;
  historyBox.replaceChildren(el("h2", "", `Also on ${dayLabel}`));

  const body = el("div", "history-body");
  body.append(el("p", "loading", "Looking through the archives…"));
  historyBox.append(body);

  try {
    const response = await fetch(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${month}/${day}`);
    if (!response.ok) {
      throw new Error(`Wikipedia answered with status ${response.status}.`);
    }

    const data = await response.json();
    const events = pickEvents(data.events || []);
    body.replaceChildren();

    if (events.length === 0) {
      body.append(el("p", "field-hint", "No events found for this day."));
      return;
    }

    const list = el("ul", "history-list");
    events.forEach((event) => list.append(buildEvent(event)));
    body.append(list, el("p", "history-source", "Source: Wikipedia"));
  } catch (error) {
    historyLoadedFor = null; // чтобы можно было повторить
    body.replaceChildren(el("p", "field-hint", `Couldn’t load events for this day. ${error.message}`));
    const retry = el("button", "button button-secondary", "Try again");
    retry.addEventListener("click", () => loadHistory());
    body.append(retry);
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
    capsule = result;
    render();
  } catch (error) {
    showMessage("error", error.message);
  }
}

loadCapsule();
