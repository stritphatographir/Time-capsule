import { errorText, requestApi, requireAuth, sendJson, uploadFile } from "./api.js";
import { avatar, button, el, emptyState, link, nameOf, showList, stamp } from "./ui.js";
import "./nav.js";

const target = document.querySelector("#profile");
const username = new URLSearchParams(location.search).get("u");
const friendshipLabel = { friends: "Friends", outgoing: "Friend request sent", incoming: "Sent you a friend request" };

function field(label, input, hint) {
  const wrapper = el("label", "", label);
  wrapper.append(input);
  if (hint) wrapper.append(el("span", "field-hint", hint));
  return wrapper;
}

function editForm(user, render) {
  const form = el("form", "stack profile-editor");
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
  const feedback = el("p", "status-line");
  feedback.setAttribute("role", "status");

  form.append(el("h2", "", "Edit profile"), field("Display name", displayName), field("Bio", bio, "Up to 280 characters."),
    field("Avatar", file, "An image up to 5 MB."), actions, feedback);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const image = file.files[0];
    if (image && image.size > 5 * 1024 ** 2) {
      feedback.textContent = "That image is over 5 MB. Choose a smaller one.";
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
    const header = el("header", "profile-header");
    const names = el("div", "profile-names");
    names.append(el("h1", "", nameOf(user)), el("p", "person-handle", `@${user.username}`));
    if (user.bio) names.append(el("p", "profile-bio", user.bio));
    const numbers = el("dl", "profile-stats");
    for (const [label, value] of [["Sealed", stats.sealed], ["Opened", stats.opened]]) {
      const item = el("div", "stat");
      item.append(el("dt", "", label), el("dd", "", value));
      numbers.append(item);
    }
    const actions = el("div", "profile-actions");
    header.append(avatar(user, "xl"), names, numbers, actions);
    target.replaceChildren(header);

    const feedback = el("p", "status-line", typeof message === "string" ? message : "");
    feedback.setAttribute("role", "status");
    if (profile.friendship === "self") {
      const edit = button("Edit profile", () => {
        const editor = editForm(user, render);
        header.after(editor.form);
        edit.disabled = true;
        editor.focus();
      });
      actions.append(edit);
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
      }, "button button-primary");
      actions.append(request);
    } else actions.append(el("span", "person-state", friendshipLabel[profile.friendship]));
    actions.append(feedback);

    const album = el("section", "section");
    const head = el("div", "section-head");
    head.append(el("h2", "", "Stamp album"), el("p", "", profile.friendship === "self"
      ? "Opened capsules your friends or everyone can see." : "Opened capsules you can read."));
    const grid = el("div", "stamp-grid album");
    const empty = profile.friendship === "self"
      ? emptyState("Opened capsules shared with friends or everyone collect here.", link("Start a capsule", "create.html"))
      : "No opened capsules to show yet.";
    showList(grid, capsules, (capsule) => stamp(capsule, { from: null }), empty);
    album.append(head, grid);
    target.append(album);
  }
  render();
}

async function load() {
  try {
    const handle = username || (await requestApi("/auth/me")).username;
    profileView(await requestApi(`/users/${encodeURIComponent(handle)}`));
  } catch (error) {
    target.replaceChildren(el("h1", "", "Profile unavailable"),
      el("p", "lede", `${error.message} Check the username, or find people from the friends page.`), link("Find friends", "friends.html", "button button-secondary"));
  }
}
if (requireAuth()) load();
