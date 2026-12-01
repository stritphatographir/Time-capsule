import { currentUser, errorText, requestApi, sendJson, token, uploadFile } from "./api.js";
import { ACCEPTED_TYPES, attachmentPicker, filePicker } from "./attachments.js";
import { avatar, button, el, link, nameOf, profileUrl, showList, timeTag } from "./ui.js";

export const REACTIONS = [["heart", "❤️", "Heart"], ["tear", "😢", "Tear"], ["laugh", "😂", "Laugh"],
  ["wow", "😮", "Wow"], ["fire", "🔥", "Fire"]];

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

export function sealedMedia(capsule, path) {
  const section = el("section", "side-block");
  const count = el("p", "field-hint");
  const room = () => 10 - (capsule.mediaCount || 0);
  const updateCount = () => {
    const n = capsule.mediaCount || 0;
    count.textContent = !n ? "No photos or recordings inside yet" : n === 1 ? "1 sealed attachment" : `${n} sealed attachments`;
  };
  updateCount();
  section.append(el("h2", "", "Photos and recordings"), count);
  if (!["owner", "contributor"].includes(capsule.myRole) || room() <= 0) return section;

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
      picker.clear();
      picker.setLimit(room());
      form.hidden = room() <= 0;
      status.textContent = sealed === 1 ? "Attachment sealed inside." : `${sealed} attachments sealed inside.`;
    } catch (error) {
      picker.files.splice(0, sealed);
      status.textContent = `${sealed ? `${sealed} sealed, the rest didn’t upload. ` : ""}${errorText(error)}`;
    } finally {
      submit.disabled = false;
    }
  });
  return section;
}

export function capsuleSocial(capsule, path) {
  const section = el("section", "social");
  section.append(el("h2", "", "Reactions"));
  const toolbar = el("div", "reaction-row");
  const reactionStatus = el("p", "status-line");
  reactionStatus.setAttribute("role", "status");
  const controls = [];
  function drawReactions() {
    for (const [key, glyph, label, control] of controls) {
      const count = capsule.reactionCounts?.[key] || 0;
      control.replaceChildren(el("span", "glyph", glyph), el("span", "", count));
      control.setAttribute("aria-label", `${label}, ${count} reactions`);
      control.setAttribute("aria-pressed", String(capsule.myReaction === key));
    }
  }
  for (const [key, glyph, label] of REACTIONS) {
    const control = button("", async () => {
      for (const entry of controls) entry[3].disabled = true;
      reactionStatus.textContent = "";
      try {
        const data = capsule.myReaction === key
          ? await requestApi(`${path}/reaction`, { method: "DELETE" })
          : await sendJson(`${path}/reaction`, "PUT", { emoji: key });
        Object.assign(capsule, data);
        drawReactions();
      } catch (error) {
        reactionStatus.textContent = errorText(error);
      } finally {
        for (const entry of controls) entry[3].disabled = false;
      }
    }, "reaction-chip");
    controls.push([key, glyph, label, control]);
    const wrap = el("span", "reaction-wrap");
    wrap.append(control);
    toolbar.append(wrap);
  }
  drawReactions();
  const commentsTitle = el("h2", "", "Comments");
  const comments = el("div", "comment-list");
  const form = el("form", "stack comment-form");
  const label = el("label", "", "Add a comment");
  const input = el("textarea");
  input.required = true;
  input.maxLength = 500;
  label.append(input);
  const submit = el("button", "button", "Post comment");
  form.append(label, submit);
  const commentStatus = el("p", "status-line");
  commentStatus.setAttribute("role", "status");
  section.append(toolbar, reactionStatus, commentsTitle, comments, form, commentStatus);

  let me;
  let records = [];
  function render() {
    showList(comments, records, (comment) => {
      const row = el("article", "comment");
      const meta = el("p", "comment-meta");
      meta.append(link(nameOf(comment.author), profileUrl(comment.author)), timeTag(comment.createdAt));
      const body = el("div", "comment-body");
      body.append(meta, el("p", "handwritten comment-text", comment.text));
      row.append(avatar(comment.author, "sm"), body);
      if (capsule.myRole === "owner" || me?.role === "admin" || me?.id === comment.author.id) {
        const remove = button("Delete comment", async () => {
          remove.disabled = true;
          try {
            await requestApi(`/comments/${encodeURIComponent(comment.id)}`, { method: "DELETE" });
            records = records.filter((record) => record.id !== comment.id);
            render();
            commentStatus.textContent = "Comment deleted.";
            input.focus();
          } catch (error) {
            commentStatus.textContent = errorText(error);
            remove.disabled = false;
          }
        }, "text-button is-danger");
        body.append(remove);
      }
      return row;
    }, "No comments yet. Say something about it.");
  }

  async function load() {
    commentStatus.textContent = "Loading comments…";
    input.disabled = submit.disabled = true;
    try {
      records = await requestApi(`${path}/comments`);
      render();
      commentStatus.textContent = "";
    } catch (error) {
      commentStatus.textContent = `Couldn’t load comments. ${errorText(error)}`;
    }
    input.disabled = submit.disabled = false;
  }
  currentUser().then((user) => { me = user; if (records.length) render(); }).catch(() => {});
  load();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      commentStatus.textContent = "Write a comment before posting.";
      return;
    }
    submit.disabled = true;
    input.readOnly = true;
    try {
      records.push(await sendJson(`${path}/comments`, "POST", { text }));
      render();
      form.reset();
      commentStatus.textContent = "Comment posted.";
    } catch (error) {
      commentStatus.textContent = errorText(error);
    } finally {
      submit.disabled = false;
      input.readOnly = false;
    }
  });
  return section;
}
