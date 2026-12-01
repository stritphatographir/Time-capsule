import { errorText, requestApi, requireAuth, sendJson } from "./api.js";
import { button, el, person, showList } from "./ui.js";
import "./nav.js";

const $ = (id) => document.getElementById(id);
const search = $("people-search");
const feedback = $("friend-status");
const searchResults = $("people-results");
let self;
let friendData;
let people = [];

function action(label, operation, success) {
  const control = button(label, async () => {
    control.disabled = true;
    try {
      await operation();
      feedback.textContent = success;
      await load();
    } catch (error) {
      feedback.textContent = errorText(error);
    } finally {
      control.disabled = false;
    }
  }, "text-button");
  return control;
}

function userRow(user, ...actions) {
  const row = el("div", "person-row");
  row.append(person(user), ...actions);
  return row;
}

function showSearch() {
  showList(searchResults, people, (user) => {
    const same = (other) => other.username === user.username;
    const existing = friendData?.friends.some(same);
    const pending = friendData?.outgoing.some((request) => same(request.to));
    const incoming = friendData?.incoming.some((request) => same(request.from));
    if (user.username === self?.username || existing || pending) {
      return userRow(user, el("small", "field-hint", existing ? "Friend" : pending ? "Request sent" : "You"));
    }
    return userRow(user, action(incoming ? "Accept" : "Add friend",
      () => sendJson("/friends/requests", "POST", { username: user.username }),
      incoming ? "Friend request accepted." : "Friend request sent."));
  }, "No people match that search.");
}

async function load() {
  const [friends, requests] = await Promise.allSettled([requestApi("/friends"), requestApi("/friends/requests")]);
  const requestUrl = (id) => `/friends/requests/${encodeURIComponent(id)}`;
  if (friends.status === "fulfilled") {
    showList($("friends"), friends.value, (user) => userRow(user, action("Remove friend", () => {
      if (!window.confirm(`Remove @${user.username} from your friends?`)) return Promise.reject(new Error("Friend kept."));
      return requestApi(`/friends/${encodeURIComponent(user.username)}`, { method: "DELETE" });
    }, "Friend removed.")), "Your friends will appear here.");
  } else $("friends").textContent = `Couldn’t load friends. ${friends.reason.message}`;
  if (requests.status === "fulfilled") {
    const { incoming, outgoing } = requests.value;
    showList($("incoming"), incoming, (request) => userRow(request.from,
      action("Accept", () => requestApi(`${requestUrl(request.id)}/accept`, { method: "POST" }), "Friend request accepted."),
      action("Decline", () => requestApi(requestUrl(request.id), { method: "DELETE" }), "Friend request declined.")),
    "No incoming requests.");
    showList($("outgoing"), outgoing, (request) => userRow(request.to,
      action("Cancel request", () => requestApi(requestUrl(request.id), { method: "DELETE" }), "Request canceled.")),
    "No outgoing requests.");
    friendData = { friends: friends.value || [], incoming, outgoing };
  } else {
    $("incoming").textContent = $("outgoing").textContent = `Couldn’t load requests. ${requests.reason.message}`;
  }
  if (people.length) showSearch();
}

if (requireAuth()) {
  requestApi("/auth/me").then((user) => { self = user; if (people.length) showSearch(); }).catch(() => {});
  load();
  search.addEventListener("submit", async (event) => {
    event.preventDefault();
    const q = search.elements.q.value.trim();
    if (!q) return;
    const submit = search.querySelector("button");
    submit.disabled = true;
    searchResults.textContent = "Searching…";
    feedback.textContent = "";
    try {
      people = await requestApi(`/users/search?${new URLSearchParams({ q })}`);
      showSearch();
    } catch (error) {
      people = [];
      searchResults.textContent = `Couldn’t search for people. ${error.message}`;
    } finally {
      submit.disabled = false;
    }
  });
}
