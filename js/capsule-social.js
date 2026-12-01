import { errorText, requestApi, sendJson, token, uploadFile } from "./api.js";
import { MAX_MEDIA_BYTES, PHOTO_TYPES } from "./attachments.js";
import { button, dateLabel, el, link, nameOf, profileUrl, showList } from "./ui.js";

const reactions = [["heart", "❤️", "Heart"], ["tear", "😢", "Tear"], ["laugh", "😂", "Laugh"],
  ["wow", "😮", "Wow"], ["fire", "🔥", "Fire"]];

export function mediaGallery(items) {
  const section = el("section", "capsule-insert");
  const gallery = el("div", "media-gallery");
  section.append(el("h2", "history-title", "Photos and recordings"), gallery);
  items.forEach((item, index) => {
    const slot = el("div");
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
  const section = el("section", "capsule-insert");
  const count = el("p", "field-hint");
  const updateCount = () => { count.textContent = `${capsule.mediaCount || 0} sealed attachment(s)`; };
  updateCount();
  section.append(el("h2", "history-title", "Attachments"), count);
  if (!["owner", "contributor"].includes(capsule.myRole) || capsule.mediaCount >= 10) return section;
  const form = el("form", "stack");
  const label = el("label", "", "Choose a photo or audio file");
  const input = el("input");
  input.type = "file";
  input.accept = [...PHOTO_TYPES, "audio/webm", "audio/mpeg", "audio/mp4", "audio/ogg"].join(",");
  input.required = true;
  label.append(input);
  const submit = el("button", "button button-secondary", "Add attachment");
  const feedback = el("p", "field-hint");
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
  const section = el("section", "capsule-insert");
  section.append(el("h2", "history-title", "Reactions"));
  const toolbar = el("div", "action-row");
  const reactionStatus = el("p", "field-hint");
  reactionStatus.setAttribute("role", "status");
  const controls = [];
  function drawReactions() {
    for (const [key, glyph, label, control] of controls) {
      const count = capsule.reactionCounts?.[key] || 0;
      control.textContent = `${glyph} ${count}`;
      control.setAttribute("aria-label", `${label}, ${count} reactions`);
      control.setAttribute("aria-pressed", String(capsule.myReaction === key));
    }
  }
  for (const [key, glyph, label] of reactions) {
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
    }, "reaction");
    controls.push([key, glyph, label, control]);
    toolbar.append(control);
  }
  drawReactions();
  const commentsTitle = el("h2", "history-title", "Comments");
  const comments = el("div", "comment-list");
  const form = el("form", "stack");
  const label = el("label", "", "Write a comment");
  const input = el("textarea");
  input.required = true;
  input.maxLength = 500;
  label.append(input);
  const submit = el("button", "button", "Post comment");
  form.append(label, submit);
  const commentStatus = el("p", "field-hint");
  commentStatus.setAttribute("role", "status");
  section.append(toolbar, reactionStatus, commentsTitle, comments, form, commentStatus);

  let me;
  let records = [];
  function render() {
    showList(comments, records, (comment) => {
      const row = el("article", "comment");
      row.append(link(nameOf(comment.author), profileUrl(comment.author)),
        el("small", "field-hint", dateLabel(comment.createdAt)), el("p", "", comment.text));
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
        }, "text-button");
        row.append(remove);
      }
      return row;
    }, "No comments yet.");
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
