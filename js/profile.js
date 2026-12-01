import { errorText, requestApi, requireAuth, sendJson, uploadFile } from "./api.js";
import { avatar, button, capsuleRow, el, link, nameOf, showList } from "./ui.js";
import "./nav.js";

const target = document.querySelector("#profile");
const username = new URLSearchParams(location.search).get("u");
const friendshipLabel = { friends: "Friend", outgoing: "Friend request sent", incoming: "Sent you a friend request" };

function field(label, input) {
  const wrapper = el("label", "", label);
  wrapper.append(input);
  return wrapper;
}

function editForm(user, render) {
  const form = el("form", "stack writing-paper");
  const displayName = el("input");
  displayName.value = user.displayName || "";
  displayName.autocomplete = "nickname";
  const bio = el("textarea");
  bio.maxLength = 280;
  bio.value = user.bio || "";
  const file = el("input");
  file.type = "file";
  file.accept = "image/*";
  const save = el("button", "button", "Save changes");
  const cancel = button("Cancel", render);
  const actions = el("div", "action-row");
  actions.append(save, cancel);
  const feedback = el("p", "field-hint");
  feedback.setAttribute("role", "status");

  form.append(field("Display name", displayName), field("Bio (up to 280 characters)", bio),
    field("Avatar (up to 5 MB)", file), actions, feedback);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const image = file.files[0];
    if (image && image.size > 5 * 1024 ** 2) {
      feedback.textContent = "Choose an image smaller than 5 MB.";
      return;
    }
    save.disabled = cancel.disabled = true;
    feedback.textContent = "Saving changes…";
    try {
      if (displayName.value.trim() !== (user.displayName || "") || bio.value.trim() !== (user.bio || "")) {
        Object.assign(user, await sendJson("/auth/me", "PATCH", {
          displayName: displayName.value.trim(), bio: bio.value.trim(),
        }));
      }
      if (image) Object.assign(user, await uploadFile("/auth/me/avatar", image));
      render("Profile saved.");
      window.dispatchEvent(new CustomEvent("profile-updated", { detail: user }));
    } catch (error) {
      feedback.textContent = errorText(error);
    } finally {
      save.disabled = cancel.disabled = false;
    }
  });
  return { form, focus: () => displayName.focus() };
}

function profileView(profile) {
  const { user, stats, capsules } = profile;
  function render(message) {
    const heading = el("div", "profile-heading");
    const title = el("div");
    title.append(el("h1", "", nameOf(user)), el("p", "field-hint", `@${user.username}`));
    heading.append(avatar(user), title);
    target.replaceChildren(heading);
    if (user.bio) target.append(el("p", "profile-bio", user.bio));
    target.append(el("p", "field-hint", `${stats.sealed} sealed / ${stats.opened} opened`));
    const feedback = el("p", "field-hint", typeof message === "string" ? message : "");
    feedback.setAttribute("role", "status");
    if (profile.friendship === "self") {
      const edit = button("Edit profile", () => {
        const editor = editForm(user, render);
        edit.replaceWith(editor.form);
        editor.focus();
      });
      target.append(edit);
      if (message) edit.focus();
    } else if (["none", "incoming"].includes(profile.friendship)) {
      const request = button(profile.friendship === "incoming" ? "Accept friend request" : "Add friend", async () => {
        request.disabled = true;
        try {
          await sendJson("/friends/requests", "POST", { username: user.username });
          profile.friendship = profile.friendship === "incoming" ? "friends" : "outgoing";
          render(friendshipLabel[profile.friendship]);
        } catch (error) {
          feedback.textContent = errorText(error);
          request.disabled = false;
        }
      });
      target.append(request);
    } else if (!message) target.append(el("p", "field-hint", friendshipLabel[profile.friendship]));
    target.append(feedback);
    const section = el("section", "ledger");
    const list = el("div");
    showList(list, capsules, (capsule) => capsuleRow(capsule), "No opened capsules to show.");
    section.append(el("h2", "", "Opened capsules"), list);
    target.append(section);
  }
  render();
}

async function load() {
  try {
    const handle = username || (await requestApi("/auth/me")).username;
    profileView(await requestApi(`/users/${encodeURIComponent(handle)}`));
  } catch (error) {
    target.replaceChildren(el("h1", "", "Profile unavailable"), el("p", "field-hint", error.message), link("Find friends", "friends.html"));
  }
}
if (requireAuth()) load();
