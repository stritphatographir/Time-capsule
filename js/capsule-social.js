import { currentUser, errorText, requestApi, sendJson, token, uploadFile } from "./api.js";
import { ACCEPTED_TYPES, attachmentPicker, filePicker } from "./attachments.js";
import { avatar, button, confirmDialog, el, link, nameOf, profileUrl, REACTIONS, showList, timeTag } from "./ui.js";

export function mediaGallery(items) {
  const section = el("section", "media-section");
  const gallery = el("div", "media-gallery");
  section.append(el("h2", "", "Photos and recordings"), gallery);
  items.forEach((item, index) => {
    const slot = el("div", `media-slot is-${item.kind}`);
    const feedback = el("p", "field-hint", "Loading attachment…");
    slot.append(feedback);
    gallery.append(slot);
    const path = `/media/${encodeURIComponent(item.id)}`;
    requestApi(path, { raw: true, auth: Boolean(token()) }).then((bytes) => {
      if (!slot.isConnected) return;
      const media = el(item.kind === "photo" ? "img" : "audio");
      const url = URL.createObjectURL(bytes);
      media.src = url;
      if (item.kind === "photo") media.alt = `Capsule photo ${index + 1}`;
      else {
        media.controls = true;
        media.setAttribute("aria-label", `Capsule audio ${index + 1}`);
      }
      media.addEventListener("error", () => {
        slot.replaceChildren(el("p", "field-hint", "This attachment could not be displayed."));
        URL.revokeObjectURL(url);
      }, { once: true });
      window.addEventListener("pagehide", (event) => { if (!event.persisted) URL.revokeObjectURL(url); }, { once: true });
      slot.replaceChildren(media);
    }).catch(() => { feedback.textContent = "This attachment is unavailable."; });
  });
  return section;
}

export function sealedMedia(capsule, path, canContribute) {
  const section = el("section", "side-block");
  const count = el("p", "field-hint");
  const room = () => 10 - (capsule.mediaCount || 0);
  const updateCount = () => {
    const n = capsule.mediaCount || 0;
    count.textContent = !n ? "No photos or recordings inside yet" : n === 1 ? "1 sealed attachment" : `${n} sealed attachments`;
  };
  updateCount();
  section.append(el("h2", "", "Photos and recordings"), count);
  if (!canContribute || room() <= 0) return section;

  // The same picker and voice recorder as the composer.
  const form = el("form", "stack attach-form");
  const actions = el("div", "attach-actions");
  const photos = filePicker(`sealed-photos-${capsule.id.replace(/\W/g, "")}`, "Add photos or audio", { accept: ACCEPTED_TYPES.join(",") });
  const record = el("button", "button button-secondary", "Record voice memo");
  record.type = "button";
  actions.append(photos.label, record);
  const status = el("p", "status-line");
  status.setAttribute("role", "status");
  const list = el("ul", "attachment-list");
  const submit = el("button", "button", "Seal attachments inside");
  submit.type = "submit";
  submit.hidden = true;
  form.append(actions, el("p", "field-hint", "Up to 10 attachments in all, 10 MB each. They stay sealed until the capsule opens."), status, list, submit);
  section.append(form);
  const picker = attachmentPicker({ photos: photos.input, record, status, list, limit: room(), extraTypes: ["audio/mpeg"] });
  new MutationObserver(() => { submit.hidden = !picker.files.length; }).observe(list, { childList: true });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (picker.busy()) {
      status.textContent = "Stop the recording before you seal it inside.";
      return;
    }
    if (!picker.files.length || submit.disabled) return;
    submit.disabled = true;
    let sealed = 0;
    try {
      for (const { file } of [...picker.files]) {
        status.textContent = `Sealing ${file.name}…`;
        await uploadFile(`${path}/media`, file);
        sealed += 1;
        capsule.mediaCount = (capsule.mediaCount || 0) + 1;
        updateCount();
      }
      form.hidden = room() <= 0;
      status.textContent = sealed === 1 ? "Attachment sealed inside." : `${sealed} attachments sealed inside.`;
    } catch (error) {
      status.textContent = `${sealed ? `${sealed} sealed, the rest didn’t upload. ` : ""}${errorText(error)}`;
    } finally {
      picker.dropFirst(sealed);
      picker.setLimit(room());
      submit.disabled = false;
    }
  });
  return section;
}

function statusLine() {
  const line = el("p", "status-line");
  line.setAttribute("role", "status");
  return line;
}

export function capsuleSocial(capsule, path) {
  const section = el("section", "social");
  section.append(...reactionBar(capsule, path), ...commentThread(capsule, path));
  return section;
}

function reactionBar(capsule, path) {
  const toolbar = el("div", "reaction-row");
  const status = statusLine();
  const chips = REACTIONS.map(([key, glyph, label]) => ({ key, glyph, label, control: button("", () => react(key), "reaction-chip") }));

  function draw() {
    for (const { key, glyph, label, control } of chips) {
      const count = capsule.reactionCounts?.[key] || 0;
      control.replaceChildren(el("span", "glyph", glyph), el("span", "", count));
      control.setAttribute("aria-label", `${label}, ${count} ${count === 1 ? "reaction" : "reactions"}`);
      control.setAttribute("aria-pressed", String(capsule.myReaction === key));
    }
  }
  async function react(key) {
    for (const { control } of chips) control.disabled = true;
    status.textContent = "";
    try {
      Object.assign(capsule, capsule.myReaction === key
        ? await requestApi(`${path}/reaction`, { method: "DELETE" })
        : await sendJson(`${path}/reaction`, "PUT", { emoji: key }));
      draw();
    } catch (error) {
      status.textContent = errorText(error);
    } finally {
      for (const { control } of chips) control.disabled = false;
    }
  }

  for (const { control } of chips) {
    const wrap = el("span", "reaction-wrap");
    wrap.append(control);
    toolbar.append(wrap);
  }
  draw();
  return [el("h2", "", "Reactions"), toolbar, status];
}

function commentThread(capsule, path) {
  const list = el("div", "comment-list");
  const form = el("form", "stack comment-form");
  const label = el("label", "", "Add a comment");
  const input = el("textarea");
  input.required = true;
  input.maxLength = 500;
  label.append(input);
  const submit = el("button", "button", "Post comment");
  form.append(label, submit);
  const status = statusLine();
  let me;
  let records = []; // oldest first, so a new comment lands right above the form

  async function remove(comment, control) {
    const sure = await confirmDialog({
      title: "Delete this comment?", body: "It can’t be brought back.", confirm: "Delete comment", cancel: "Keep it", danger: true,
    });
    if (!sure) return;
    control.disabled = true;
    try {
      await requestApi(`/comments/${encodeURIComponent(comment.id)}`, { method: "DELETE" });
      records = records.filter((record) => record.id !== comment.id);
      draw();
      status.textContent = "Comment deleted.";
      input.focus();
    } catch (error) {
      status.textContent = errorText(error);
      control.disabled = false;
    }
  }

  function row(comment) {
    const item = el("article", "comment");
    const meta = el("p", "comment-meta");
    meta.append(link(nameOf(comment.author), profileUrl(comment.author)), timeTag(comment.createdAt));
    const body = el("div", "comment-body");
    body.append(meta, el("p", "handwritten comment-text", comment.text));
    if (capsule.myRole === "owner" || me?.role === "admin" || me?.id === comment.author.id) {
      const control = button("Delete comment", () => remove(comment, control), "text-button is-quiet");
      body.append(control);
    }
    item.append(avatar(comment.author, "sm"), body);
    return item;
  }

  function draw() {
    showList(list, records, row, "No comments yet. Say something about it.");
  }

  async function load() {
    status.textContent = "Loading comments…";
    input.disabled = submit.disabled = true;
    try {
      records = (await requestApi(`${path}/comments`)).reverse();
      draw();
      status.textContent = "";
    } catch (error) {
      status.textContent = `Couldn’t load comments. ${errorText(error)}`;
    }
    input.disabled = submit.disabled = false;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      status.textContent = "Write a comment before posting.";
      return;
    }
    submit.disabled = true;
    input.readOnly = true;
    try {
      records.push(await sendJson(`${path}/comments`, "POST", { text }));
      draw();
      form.reset();
      status.textContent = "Comment posted.";
    } catch (error) {
      status.textContent = errorText(error);
    } finally {
      submit.disabled = false;
      input.readOnly = false;
    }
  });
  currentUser().then((user) => { me = user; if (records.length) draw(); }).catch(() => {});
  load();
  return [el("h2", "", "Comments"), list, form, status];
}
