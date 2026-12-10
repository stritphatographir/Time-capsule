import { currentUser, errorText, requestApi, requireAuth, sendJson } from "./api.js";
import { button, confirmDialog, el, emptyState, person, showList, timeTag } from "./ui.js";
import "./nav.js";

const $ = (id) => document.getElementById(id);
const search = $("people-search");
const feedback = $("friend-status");
const searchResults = $("people-results");
let self;
let friendData;
let people = [];

// An operation that returns false was called off by the reader.
function action(label, operation, success, className = "button button-secondary button-small") {
  const control = button(label, async () => {
    control.disabled = true;
    try {
      if (await operation() === false) return;
      feedback.textContent = success;
      await load();
    } catch (error) {
      feedback.textContent = errorText(error);
    } finally {
      control.disabled = false;
    }
  }, className);
  return control;
}

function userRow(user, ...actions) {
  const row = el("div", "person-row");
  const controls = el("div", "person-actions");
  controls.append(...actions);
  row.append(person(user, "lg"), controls);
  return row;
}

function showSearch() {
  showList(searchResults, people, (user) => {
    const same = (other) => other.username === user.username;
    const existing = friendData?.friends.some(same);
    const pending = friendData?.outgoing.some((request) => same(request.to));
    const incoming = friendData?.incoming.some((request) => same(request.from));
    if (user.username === self?.username || existing || pending) {
      return userRow(user, el("span", "person-state", existing ? "Friends" : pending ? "Request sent" : "That’s you"));
    }
    return userRow(user, action(incoming ? "Accept request" : "Add friend",
      () => sendJson("/friends/requests", "POST", { username: user.username }),
      incoming ? "Friend request accepted." : "Friend request sent.", "button button-small"));
  }, "Nobody matches that search. Check the spelling, or search by username.");
}

function friendTile(user) {
  const tile = el("div", "friend-tile");
  const remove = action("Remove", async () => await confirmDialog({
    title: `Remove @${user.username}?`,
    body: "You’ll stop seeing each other’s capsules in the feed. You can send a new request later.",
    confirm: "Remove friend",
    cancel: "Keep friend",
    danger: true,
  }) && requestApi(`/friends/${encodeURIComponent(user.username)}`, { method: "DELETE" }), "Friend removed.", "text-button is-quiet");
  remove.setAttribute("aria-label", `Remove @${user.username} from friends`);
  tile.append(person(user, "lg"), remove);
  return tile;
}

async function load() {
  const [friends, requests] = await Promise.allSettled([requestApi("/friends"), requestApi("/friends/requests")]);
  const requestUrl = (id) => `/friends/requests/${encodeURIComponent(id)}`;
  if (friends.status === "fulfilled") {
    showList($("friends"), friends.value, friendTile,
      emptyState("No friends yet. Search for someone by username to send a request."));
  } else $("friends").textContent = `Couldn’t load friends. ${friends.reason.message}`;
  if (requests.status === "fulfilled") {
    const { incoming, outgoing } = requests.value;
    showList($("incoming"), incoming, (request) => {
      const row = userRow(request.from,
        action("Accept", () => requestApi(`${requestUrl(request.id)}/accept`, { method: "POST" }), "Friend request accepted.", "button button-small"),
        action("Decline", () => requestApi(requestUrl(request.id), { method: "DELETE" }), "Friend request declined."));
      row.querySelector(".person-names")?.append(timeTag(request.createdAt));
      return row;
    }, "No requests right now.");
    showList($("outgoing"), outgoing, (request) => userRow(request.to,
      action("Cancel", () => requestApi(requestUrl(request.id), { method: "DELETE" }), "Request canceled.", "text-button")),
    "You haven’t sent any requests that are still waiting.");
    friendData = { friends: friends.value || [], incoming, outgoing };
    $("incoming-title").textContent = incoming.length ? `Requests for you (${incoming.length})` : "Requests for you";
    // On a phone the requests column comes first only when someone is waiting for an answer.
    document.querySelector(".friends-layout").classList.toggle("has-incoming", incoming.length > 0);
  } else {
    $("incoming").textContent = $("outgoing").textContent = `Couldn’t load requests. ${requests.reason.message}`;
  }
  if (people.length) showSearch();
  $("friends-loading")?.remove();
  for (const section of document.querySelectorAll("[data-after-load]")) section.hidden = false;
}

if (requireAuth()) {
  currentUser().then((user) => { self = user; if (people.length) showSearch(); }).catch(() => {});
  load();
  search.addEventListener("submit", async (event) => {
    event.preventDefault();
    const q = search.elements.q.value.trim();
    if (!q) return;
    const submit = search.querySelector("button");
    submit.disabled = true;
    searchResults.replaceChildren(el("p", "loading", "Searching…"));
    feedback.textContent = "";
    try {
      people = await requestApi(`/users/search?${new URLSearchParams({ q })}`);
      showSearch();
      feedback.textContent = people.length === 1 ? "1 person found." : `${people.length || "No"} people found.`;
    } catch (error) {
      people = [];
      searchResults.textContent = `Couldn’t search for people. ${error.message}`;
    } finally {
      submit.disabled = false;
    }
  });
}
