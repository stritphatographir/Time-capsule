// The owner's toolbar on a capsule page: edit while sealed, choose who can read it,
// copy the public link, and delete.
import { authConfig, deleteCapsule, errorText, updateCapsule } from "./api.js";
import { button, capsuleUrl, confirmDialog, el, toast } from "./ui.js";

export const VISIBILITY = [
  ["private", "Only you and the people it’s addressed to"],
  ["friends", "Your friends too"],
  ["public", "Anyone with the link"],
];
const SHORT_VISIBILITY = { private: "Private", friends: "Friends", public: "Public" };

const pad = (n) => String(n).padStart(2, "0");
export function toLocalInputValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const shareUrl = (capsule) => new URL(capsuleUrl(capsule.id), location.href).href;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and insecure origins: fall back to a hidden selection.
    const area = el("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.append(area);
    area.select();
    const done = document.execCommand?.("copy");
    area.remove();
    return Boolean(done);
  }
}

function field(labelText, input, hint) {
  const wrap = el("div", "field");
  const label = el("label", "", labelText);
  label.htmlFor = input.id;
  wrap.append(label, input);
  if (hint) {
    const note = el("p", "field-hint", hint);
    note.id = `${input.id}-hint`;
    input.setAttribute("aria-describedby", note.id);
    wrap.append(note);
  }
  return wrap;
}

/* Edit while sealed. The letter and prediction are sealed even from the owner, so those
   fields start empty and only replace the sealed text when something is written. */
function editSheet(capsule, { onSaved, onClose }) {
  const form = el("form", "edit-sheet stack");
  form.noValidate = true;
  const title = el("input");
  title.id = "edit-title";
  title.maxLength = 100;
  title.required = true;
  title.value = capsule.title;
  const opensAt = el("input");
  opensAt.id = "edit-open-at";
  opensAt.type = "datetime-local";
  opensAt.required = true;
  if (capsule.openAt) opensAt.value = toLocalInputValue(new Date(capsule.openAt));
  const letter = el("textarea");
  letter.id = "edit-message";
  letter.className = "handwritten";
  letter.maxLength = 5000;
  letter.placeholder = "Write a new version of the letter";
  const prediction = el("input");
  prediction.id = "edit-prediction";
  prediction.maxLength = 240;
  prediction.placeholder = "A new prediction";
  const error = el("p", "field-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const save = el("button", "button button-primary", "Save and reseal");
  save.type = "submit";
  const cancel = button("Cancel", () => onClose());
  const actions = el("div", "action-row");
  actions.append(save, cancel);
  form.append(
    el("h2", "", "Edit the sealed capsule"),
    field("Title", title),
    field("Opens on", opensAt, "Your local time."),
    field("Letter", letter, "Your letter stays sealed, even from you. Leave this empty to keep it as it is, or write a new version to replace it."),
    field("Prediction", prediction, "Leave empty to keep the sealed prediction."),
    error, actions,
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    const { minLeadSeconds = 60 } = await authConfig();
    const changes = {};
    const problems = [];
    const newTitle = title.value.trim();
    if (!newTitle) problems.push([title, "Enter a title."]);
    else if (newTitle !== capsule.title) changes.title = newTitle;
    const when = Date.parse(opensAt.value);
    if (!Number.isFinite(when)) problems.push([opensAt, "Choose when the capsule opens."]);
    else if (opensAt.value !== toLocalInputValue(new Date(capsule.openAt || 0))) {
      if (when < Date.now() + minLeadSeconds * 1000) problems.push([opensAt, `Pick a time at least ${minLeadSeconds < 120 ? `${minLeadSeconds} seconds` : `${Math.round(minLeadSeconds / 60)} minutes`} from now.`]);
      else changes.openAt = new Date(when).toISOString();
    }
    if (letter.value.trim()) changes.message = letter.value.trim();
    if (prediction.value.trim()) changes.prediction = prediction.value.trim();
    for (const input of [title, opensAt]) input.removeAttribute("aria-invalid");
    if (problems.length) {
      for (const [input] of problems) input.setAttribute("aria-invalid", "true");
      error.textContent = problems.map(([, text]) => text).join(" ");
      error.hidden = false;
      problems[0][0].focus();
      return;
    }
    if (!Object.keys(changes).length) {
      onClose();
      toast("Nothing changed.");
      return;
    }
    save.disabled = cancel.disabled = true;
    error.hidden = true;
    try {
      const updated = await updateCapsule(capsule.id, changes);
      toast("Saved. The capsule is sealed again.");
      onSaved(updated);
    } catch (failure) {
      error.textContent = `Couldn’t save the changes. ${errorText(failure)}`;
      error.hidden = false;
      save.disabled = cancel.disabled = false;
    }
  });
  return { form, focus: () => title.focus() };
}

export function ownerBar(capsule, { state, onSaved, onVisibility }) {
  const bar = el("div", `owner-bar is-${state}`);
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Your capsule");
  const wrap = el("div", "owner-wrap");
  wrap.append(bar);

  // Visibility works in every state, also after opening.
  const select = el("select", "owner-select");
  select.id = `visibility-${capsule.id.replace(/\W/g, "")}`;
  for (const [value, text] of VISIBILITY) {
    const option = el("option", "", text);
    option.value = value;
    select.append(option);
  }
  select.value = capsule.visibility || "private";
  const visibility = el("label", "owner-visibility");
  visibility.htmlFor = select.id;
  visibility.append(el("span", "owner-label", "Who can read it"), select);

  const copy = button("Copy link", async () => {
    const ok = await copyText(shareUrl(capsule));
    toast(ok ? "Link copied. Anyone with it can read this capsule once it’s open." : `Copy this link: ${shareUrl(capsule)}`);
  }, "button button-secondary button-small");
  copy.hidden = select.value !== "public";

  let previous = select.value;
  select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      await updateCapsule(capsule.id, { visibility: select.value });
      previous = select.value;
      capsule.visibility = select.value;
      onVisibility?.(select.value);
      copy.hidden = select.value !== "public";
      toast(`Visibility set to ${SHORT_VISIBILITY[select.value].toLowerCase()}.`);
    } catch (failure) {
      select.value = previous;
      toast(`Couldn’t change who can read it. ${errorText(failure)}`);
    } finally {
      select.disabled = false;
    }
  });

  const remove = button("Delete", async () => {
    const sure = await confirmDialog({
      title: "Delete this capsule?",
      body: `“${capsule.title}” and everything inside it, the letter, notes, photos and recordings, will be gone for good. The people it was sent to lose it too.`,
      confirm: "Delete capsule",
      cancel: "Keep it",
      danger: true,
    });
    if (!sure) return;
    remove.disabled = true;
    try {
      await deleteCapsule(capsule.id);
      location.replace("home.html");
    } catch (failure) {
      toast(`Couldn’t delete the capsule. ${errorText(failure)}`);
      remove.disabled = false;
    }
  }, "text-button is-danger");

  const leading = el("div", "owner-actions");
  if (state === "sealed") {
    let sheet = null;
    const close = () => {
      sheet?.form.remove();
      sheet = null;
      edit.setAttribute("aria-expanded", "false");
    };
    // The same button opens the editor and, pressed again, closes it.
    const edit = button("Edit", () => {
      if (sheet) {
        close();
        return;
      }
      sheet = editSheet(capsule, { onSaved, onClose() { close(); edit.focus(); } });
      wrap.append(sheet.form);
      edit.setAttribute("aria-expanded", "true");
      sheet.focus();
    }, "button button-secondary button-small");
    edit.setAttribute("aria-expanded", "false");
    leading.append(edit);
  }
  leading.append(visibility, copy);
  bar.append(leading, remove);
  return wrap;
}
