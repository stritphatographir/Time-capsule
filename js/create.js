import { authConfig, capsuleNumber, createCapsule, currentUser, errorText, requestApi, requireAuth, searchSongsOnServer, uploadFile } from "./api.js";
import {
  avatar, button, capsuleSprite, capsuleUrl, el, hollowImage, icon, LOCALE, nameOf, reducedMotion, toLocalInputValue,
} from "./ui.js";
import { attachmentPicker } from "./attachments.js";
import "./nav.js";
const form = document.getElementById("capsule-form");
const titleInput = document.getElementById("title");
const messageInput = document.getElementById("message");
const openAtInput = document.getElementById("openAt");
const charCount = document.getElementById("char-count");

const songQuery = document.getElementById("song-query");
const songSearchButton = document.getElementById("song-search-button");
const songStatus = document.getElementById("song-status");
const songResults = document.getElementById("song-results");
const selectedBox = document.getElementById("selected-song");

const resultBox = document.getElementById("result");
const submitButton = form.querySelector('button[type="submit"]');

const MAX_MESSAGE = 5000;

let selectedSong = null;
let searchCounter = 0;

openAtInput.min = toLocalInputValue(new Date());

// The server's minimum lead time; the dev server can shorten it for demos.
let minLeadSeconds = 60;
const leadText = () => minLeadSeconds % 60 === 0
  ? `${minLeadSeconds / 60} minute${minLeadSeconds === 60 ? "" : "s"}` : `${minLeadSeconds} seconds`;

messageInput.addEventListener("input", () => {
  charCount.textContent = `${messageInput.value.length} / ${MAX_MESSAGE}`;
});

function validate() {
  const errors = {};
  const title = titleInput.value.trim();
  const message = messageInput.value.trim();

  if (title.length < 1 || title.length > 100) {
    errors.title = "Enter a title of up to 100 characters.";
  }

  if (message.length < 1) {
    errors.message = "Write a few words for your future self.";
  } else if (message.length > MAX_MESSAGE) {
    errors.message = `The letter is too long. The limit is ${MAX_MESSAGE} characters.`;
  }

  if (!openAtInput.value || !Number.isFinite(Date.parse(openAtInput.value))) {
    errors.openAt = "Choose when the capsule opens.";
  } else if (Date.parse(openAtInput.value) < Date.now() + minLeadSeconds * 1000 && quickLead?.kind !== "demo") {
    errors.openAt = `Choose a time at least ${leadText()} from now.`;
  }

  return errors;
}

function showErrors(errors) {
  let firstInvalid;
  ["title", "message", "prediction", "openAt"].forEach((name) => {
    const input = document.getElementById(name);
    const box = document.getElementById(`${name}-error`);

    if (errors[name]) {
      box.textContent = errors[name];
      box.hidden = false;
      input.setAttribute("aria-invalid", "true");
      firstInvalid ??= input;
    } else {
      box.hidden = true;
      input.removeAttribute("aria-invalid");
    }
    // Скринридеру нужны и текст ошибки, и обычная подсказка к полю.
    const hint = { message: "char-count", prediction: "prediction-hint", openAt: "opening-hint" }[name];
    const descriptions = [hint, errors[name] && box.id].filter(Boolean);
    if (descriptions.length) input.setAttribute("aria-describedby", descriptions.join(" "));
    else input.removeAttribute("aria-describedby");
  });
  firstInvalid?.focus();
  return Boolean(firstInvalid);
}

async function searchSongs() {
  const term = songQuery.value.trim();
  const myId = ++searchCounter;
  songResults.replaceChildren();
  if (!term) {
    songStatus.textContent = "Type a song or an artist first.";
    return;
  }

  songStatus.textContent = "Searching…";

  try {
    const songs = await searchSongsOnServer(term);
    if (myId !== searchCounter) return; // Пока шёл запрос, пользователь запустил другой поиск.

    if (songs.length === 0) {
      songStatus.textContent = `No songs found for “${term}”. Try another spelling.`;
      return;
    }

    songStatus.textContent = "";
    songs.forEach((song) => songResults.append(buildResult(song)));
  } catch (error) {
    if (myId !== searchCounter) return;
    songStatus.textContent = `Couldn’t search for songs. ${error.message}`;
  }
}

function buildResult(song) {
  const item = el("li");
  const button = el("button", "song-option");
  button.type = "button";

  if (song.artwork) {
    const art = el("img");
    art.src = song.artwork;
    art.alt = "";
    art.width = 48;
    art.height = 48;
    button.append(art);
  }

  const text = el("span", "song-text");
  text.append(el("span", "song-name", song.title), el("span", "song-artist", song.artist));

  button.append(text);
  button.addEventListener("click", () => chooseSong(song));
  item.append(button);
  return item;
}

function chooseSong(song) {
  selectedSong = song;

  songResults.replaceChildren();
  songStatus.textContent = "";
  renderSelectedSong();
  selectedBox.querySelector("button").focus();
}

function renderSelectedSong() {
  selectedBox.replaceChildren();
  selectedBox.hidden = selectedSong === null;
  if (!selectedSong) return;

  if (selectedSong.artwork) {
    const art = el("img");
    art.src = selectedSong.artwork;
    art.alt = "";
    art.width = 72;
    art.height = 72;
    selectedBox.append(art);
  } else {
    const art = el("span", "song-art-fallback");
    art.append(icon("song"));
    selectedBox.append(art);
  }

  const info = el("div", "selected-info");
  info.append(el("p", "song-name", selectedSong.title), el("p", "song-artist", selectedSong.artist));

  if (selectedSong.previewUrl) {
    const audio = el("audio");
    audio.controls = true;
    audio.src = selectedSong.previewUrl;
    info.append(audio);
  } else {
    info.append(el("p", "field-hint", "This song has no audio preview."));
  }

  const remove = el("button", "text-button is-danger", "Remove song");
  remove.type = "button";
  remove.addEventListener("click", () => {
    selectedSong = null;
    renderSelectedSong();
    songQuery.focus();
  });
  info.append(remove);

  selectedBox.append(info);
}

songSearchButton.addEventListener("click", searchSongs);

// Enter в поле поиска ищет песню, а не отправляет всю форму
songQuery.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    searchSongs();
  }
});


const $ = (id) => document.getElementById(id);
const panels = [...document.querySelectorAll("[data-step]")];
const markers = [...$("composer-steps").children];
const back = $("previous");
const next = $("advance");
const finish = $("finish");
const review = $("review");
const attachments = attachmentPicker();
const templates = [
  ["Me in 1 year", "What do I hope I’ll thank myself for?", 1],
  ["Me at 30", "What do I want to remember about this age?"],
  ["New Year", "What would I carry into the next year?", 0],
  ["Graduation", "Who helped me get here?"],
  ["Wedding", "What do I hope we’ll still laugh about?"],
  ["Baby’s 18th", "What do I want you to know about your first days?", 18],
  ["Blank", "Start with an empty page."],
];
let step = 0;
let saved = null;
let remaining = [];

function setStep(index) {
  step = index;
  panels.forEach((panel, position) => {
    panel.hidden = position !== step;
    markers[position].classList.toggle("is-done", position < step);
    if (position === step) markers[position].setAttribute("aria-current", "step");
    else markers[position].removeAttribute("aria-current");
  });
  back.hidden = step === 0;
  next.hidden = step === panels.length - 1;
  next.textContent = ["Add attachments", "Choose the day", "Review and seal"][step] || "Continue";
  submitButton.hidden = step !== panels.length - 1;
}

// A template fills the title and the date. Switching templates replaces only what the
// previous template filled in; anything the writer typed or picked stays.
const filled = { title: "", openAt: "" };
for (const [title, prompt, years] of templates) {
  const control = button(title, () => {
    if (titleInput.value === filled.title) {
      titleInput.value = filled.title = title === "Blank" ? "" : title;
    }
    messageInput.placeholder = title === "Blank" ? "Dear future me," : prompt;
    if (openAtInput.value === filled.openAt) {
      let value = "";
      if (years !== undefined) {
        const date = new Date();
        if (years === 0) date.setFullYear(date.getFullYear() + 1, 0, 1);
        else date.setFullYear(date.getFullYear() + years);
        value = toLocalInputValue(date);
      }
      openAtInput.value = filled.openAt = value;
      quickLead = null;
      syncChips();
    }
    for (const other of $("templates").children) other.setAttribute("aria-pressed", String(other === control));
  }, "template-card");
  control.setAttribute("aria-pressed", "false");
  $("templates").append(control);
}

/* Quick dates. "In 1 minute" is for demos: it counts from the moment of sealing, so time
   spent on the review step doesn't push it under the server's minimum. */
let quickLead = null;
const QUICK = [
  ["demo", () => `In ${minLeadSeconds <= 60 ? "1 minute" : leadText()} (demo)`],
  ["month", () => "In 1 month"],
  ["year", () => "In 1 year"],
  ["five", () => "In 5 years"],
];
function quickDate(kind) {
  const date = new Date();
  if (kind === "demo") date.setTime(date.getTime() + Math.max(60, minLeadSeconds + 5) * 1000);
  if (kind === "month") date.setMonth(date.getMonth() + 1);
  if (kind === "year") date.setFullYear(date.getFullYear() + 1);
  if (kind === "five") date.setFullYear(date.getFullYear() + 5);
  return date;
}
const chips = el("div", "date-chips");
chips.setAttribute("role", "group");
chips.setAttribute("aria-label", "Quick dates");
function syncChips() {
  for (const chip of chips.children) {
    chip.setAttribute("aria-pressed", String(chip.dataset.kind === quickLead?.kind));
    chip.textContent = QUICK.find(([kind]) => kind === chip.dataset.kind)[1]();
  }
}
for (const [kind] of QUICK) {
  const chip = button("", () => {
    const date = quickDate(kind);
    openAtInput.value = toLocalInputValue(date);
    quickLead = kind === "demo" ? { kind, ms: date.getTime() - Date.now(), value: openAtInput.value } : { kind, value: openAtInput.value };
    syncChips();
    showErrors({});
  }, "date-chip");
  chip.dataset.kind = kind;
  chips.append(chip);
}
syncChips();
openAtInput.closest("label").after(chips);
openAtInput.addEventListener("input", () => {
  quickLead = null;
  syncChips();
});
// The demo chip's time is relative; anything else is the exact date shown.
function openAtValue() {
  if (quickLead?.kind === "demo" && openAtInput.value === quickLead.value) {
    return new Date(Date.now() + Math.max(quickLead.ms, (minLeadSeconds + 5) * 1000));
  }
  return new Date(openAtInput.value);
}
authConfig().then((config) => {
  if (Number.isFinite(config?.minLeadSeconds) && config.minLeadSeconds >= 0) minLeadSeconds = config.minLeadSeconds;
  $("opening-hint").textContent = `Your local time. Pick at least ${leadText()} from now.`;
  syncChips();
});

const friendNames = new Map();
function showDelivery(friends) {
  for (const friend of friends) friendNames.set(friend.username, nameOf(friend));
  const delivery = $("delivery");
  delivery.replaceChildren(el("p", "field-hint", "Leave everyone unticked to seal it for yourself. Recipients can open it on the day. Contributors can add notes and photos before then."));
  if (!friends.length) {
    const action = el("a", "", "Add friends to send capsules to them");
    action.href = "friends.html";
    delivery.append(action);
  }
  const list = el("div", "friend-choices");
  delivery.append(list);
  for (const friend of friends) {
    const row = el("fieldset", "friend-choice");
    const legend = el("legend", "");
    legend.append(avatar(friend, "sm"), nameOf(friend));
    row.append(legend);
    for (const [name, text] of [["recipient", "Recipient"], ["contributor", "Contributor"]]) {
      const label = el("label", "choice-chip");
      const input = el("input");
      input.type = "checkbox";
      input.name = name;
      input.value = friend.username;
      label.append(input, text);
      row.append(label);
      input.addEventListener("change", () => {
        if (selected(name).length <= 20) return;
        input.checked = false;
        report("You can choose up to 20 recipients and 20 contributors.");
      });
    }
    list.append(row);
  }
}

const selected = (role) => new FormData(form).getAll(role);

function payload() {
  return {
    title: titleInput.value.trim(),
    message: messageInput.value.trim(),
    prediction: $("prediction").value.trim() || null,
    song: selectedSong,
    openAt: openAtValue().toISOString(),
    hideOpenDate: $("mystery").checked,
    visibility: $("visibility").value,
    recipientUsernames: selected("recipient"),
    contributorUsernames: selected("contributor"),
  };
}

function previewHollow(capsule) {
  const hollow = el("div", "hollow");
  hollow.style.backgroundImage = hollowImage(capsule);
  hollow.append(capsuleSprite(capsule));
  return hollow;
}

/* A capsule's colour comes from its id, so the preview only learns it once the capsule is saved. */
async function recolorPreview(capsule) {
  const hollow = previewHollow(capsule);
  const ready = [...hollow.querySelectorAll("img")].map((img) => img.decode().catch(() => {}));
  await Promise.race([Promise.all(ready), new Promise((resolve) => setTimeout(resolve, 800))]);
  $("seal-preview").replaceChildren(hollow);
  await hollow.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 250, easing: "ease-out" }).finished;
}

function showReview() {
  const data = payload();
  const names = data.recipientUsernames.map((username) => friendNames.get(username) || `@${username}`);
  $("seal-preview").replaceChildren(previewHollow({}));
  const excerpt = el("p", "review-letter handwritten", data.message);
  review.replaceChildren(el("h3", "", data.title), excerpt);
  const lines = [
    ["Opens", (quickLead?.kind === "demo" && openAtInput.value === quickLead.value
      ? `${QUICK[0][1]().replace(" (demo)", "")} after you seal it`
      : new Date(data.openAt).toLocaleString(LOCALE, { dateStyle: "long", timeStyle: "short" })) + (data.hideOpenDate ? " (a secret to everyone else)" : "")],
    ["For", names.length ? new Intl.ListFormat("en", { type: "conjunction" }).format(names) : "Future you"],
    ["Contributors", data.contributorUsernames.join(", ") || "None"],
    ["Visibility", $("visibility").selectedOptions[0].textContent],
    ["Attachments", attachments.files.length],
  ];
  if (data.song) lines.push(["Song", `${data.song.title} by ${data.song.artist}`]);
  if (data.prediction) lines.push(["Prediction", data.prediction]);
  const details = el("dl", "review-details");
  for (const [label, value] of lines) details.append(el("dt", "", label), el("dd", "", value));
  review.append(details);
}

function report(message) {
  resultBox.textContent = message;
  resultBox.hidden = !message;
  if (message) resultBox.focus();
}

function move(index) {
  report("");
  setStep(index);
  panels[step].querySelector("h2").focus();
}

next.addEventListener("click", () => {
  if (step === 1 && attachments.busy()) {
    report("Stop the recording before you continue.");
    return;
  }
  const { openAt, ...letterErrors } = validate();
  if (step === 0 && showErrors(letterErrors)) return;
  if (step === 2 && showErrors(openAt ? { openAt } : {})) return;
  if (step === 2) showReview();
  move(step + 1);
});
back.addEventListener("click", () => move(step - 1));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (step !== 3 || submitButton.disabled) return;
  if (!saved) {
    const errors = validate();
    if (Object.keys(errors).length) {
      move(errors.title || errors.message ? 0 : 2);
      showErrors(errors);
      return;
    }
  }
  submitButton.disabled = back.disabled = true;
  report("");
  try {
    if (!saved) {
      saved = await createCapsule(payload());
      dropDraft();
      remaining = attachments.files.map(({ file }) => file);
      back.hidden = true;
      finish.href = capsuleUrl(saved.id);
    }
    while (remaining.length) {
      await uploadFile(`/capsules/${capsuleNumber(saved.id)}/media`, remaining[0]);
      remaining.shift();
    }
    await recolorPreview(saved);
    $("seal-preview").classList.add("is-sealing");
    submitButton.textContent = "Sealed";
    report("");
    $("seal-preview").setAttribute("aria-hidden", "false");
    $("seal-preview").setAttribute("role", "status");
    $("seal-preview").setAttribute("aria-label", "Capsule sealed");
    setTimeout(() => location.assign(finish.href), reducedMotion() ? 0 : 1000);
  } catch (error) {
    if (saved) {
      report(`Your capsule is sealed. ${remaining.length} attachment(s) still need uploading. ${errorText(error)}`);
      finish.hidden = false;
      submitButton.textContent = "Retry attachments";
    } else {
      const errors = {};
      for (const { field, message } of error.fields || []) {
        const name = field.replace(/^body\./, "");
        if (["title", "message", "prediction", "openAt"].includes(name)) errors[name] = message;
      }
      if (error.code === "invalid_open_date") errors.openAt = error.message;
      if (Object.keys(errors).length) {
        move(errors.title || errors.message || errors.prediction ? 0 : 2);
        showErrors(errors);
      }
      if (!Object.keys(errors).length || (error.fields || []).length > Object.keys(errors).length) report(errorText(error));
      back.disabled = false;
    }
    submitButton.disabled = false;
  }
});

/* A session can end while a letter is half written. The text waits in this tab, under the
   writer's own id, until they are back from the login page. */
const draftFields = [titleInput, messageInput, $("prediction"), openAtInput];
let draftKey = null;
function saveDraft() {
  if (!draftKey || saved) return;
  try {
    sessionStorage.setItem(draftKey, JSON.stringify(draftFields.map((input) => input.value)));
  } catch {
    // Without storage the draft lives on this page only.
  }
}
function dropDraft() {
  try {
    if (draftKey) sessionStorage.removeItem(draftKey);
  } catch {
    // Nothing was stored.
  }
}
async function restoreDraft() {
  draftKey = `capsule-draft:${(await currentUser()).id}`;
  const values = JSON.parse(sessionStorage.getItem(draftKey) || "[]");
  if (draftFields.some((input) => input.value)) return saveDraft();
  draftFields.forEach((input, index) => { input.value = values[index] || ""; });
  charCount.textContent = `${messageInput.value.length} / ${MAX_MESSAGE}`;
}
// Templates and date chips fill fields from a click, so clicks count too.
for (const type of ["input", "click"]) form.addEventListener(type, saveDraft);

if (requireAuth()) {
  restoreDraft().catch(() => {});
  setStep(0);
  form.hidden = false;
  requestApi("/friends").then(showDelivery).catch((error) => {
    $("delivery").textContent = `Couldn’t load friends. You can still seal a capsule for yourself. ${error.message}`;
  });
}
