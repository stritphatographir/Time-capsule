import { errorText, requestApi, sendJson, token, uploadFile } from "./api.js";
import { MAX_MEDIA_BYTES, PHOTO_TYPES } from "./attachments.js";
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
  const updateCount = () => {
    const n = capsule.mediaCount || 0;
    count.textContent = !n ? "No photos or recordings inside yet" : n === 1 ? "1 sealed attachment" : `${n} sealed attachments`;
  };
  updateCount();
  section.append(el("h2", "", "Photos and recordings"), count);
  if (!["owner", "contributor"].includes(capsule.myRole) || capsule.mediaCount >= 10) return section;
  const form = el("form", "stack attach-form");
  const label = el("label", "", "Add a photo or audio file");
  const input = el("input");
  input.type = "file";
  input.accept = [...PHOTO_TYPES, "audio/webm", "audio/mpeg", "audio/mp4", "audio/ogg"].join(",");
  input.required = true;
  label.append(input);
  const submit = el("button", "button button-secondary", "Add attachment");
  const feedback = el("p", "status-line");
  feedback.setAttribute("role", "status");
  form.append(label, submit);
  section.append(form, feedback);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = input.files[0];
    if (!file || file.size > MAX_MEDIA_BYTES) {
      feedback.textContent = "Choose a file of up to 10 MB.";
      return;
    }
    submit.disabled = input.disabled = true;
    try {
      await uploadFile(`${path}/media`, file);
      capsule.mediaCount = (capsule.mediaCount || 0) + 1;
      updateCount();
      form.reset();
      form.hidden = capsule.mediaCount >= 10;
      feedback.textContent = "Attachment sealed.";
    } catch (error) {
      feedback.textContent = errorText(error);
    } finally {
      submit.disabled = input.disabled = false;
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
  requestApi("/auth/me").then((user) => { me = user; if (records.length) render(); }).catch(() => {});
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
