import { currentUser, loginUrl, requestApi, setToken, token, updateCurrentUser } from "./api.js";
import { avatar, button, capsuleUrl, el, icon, link, nameOf, profileUrl, timeTag } from "./ui.js";

const header = document.querySelector("#site-header");
let signedIn = Boolean(token());
const navItems = [["Home", "home.html", "home"], ["Feed", "feed.html", "feed"], ["Friends", "friends.html", "friends"]];
const mobileItems = [navItems[0], navItems[1], ["New", "create.html", "create"], navItems[2]];
const here = (href) => location.pathname.endsWith("/" + href);

function brand() {
  const anchor = link("", signedIn ? "home.html" : "index.html", "brand");
  const wrap = el("span", "brand-wrap");
  const mark = el("span", "brand-mark");
  mark.append(el("span", "", "TC"));
  wrap.append(mark);
  anchor.append(wrap, "Time Capsule");
  anchor.setAttribute("aria-label", "Time Capsule home");
  return anchor;
}

function navigation(items, className, label, withIcons) {
  const nav = el("nav", className);
  nav.setAttribute("aria-label", label);
  for (const [text, href, glyph] of items) {
    const item = link("", href);
    if (withIcons) item.append(icon(glyph));
    item.append(text);
    if (here(href)) item.setAttribute("aria-current", "page");
    nav.append(item);
  }
  return nav;
}

function dropdown(label) {
  const details = el("details", "nav-menu");
  const summary = el("summary", "nav-summary", label);
  const panel = el("div", "nav-panel");
  details.append(summary, panel);
  details.addEventListener("toggle", () => {
    if (details.open) header.querySelectorAll(".nav-menu[open]").forEach((other) => {
      if (other !== details) other.open = false;
    });
  });
  details.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !details.open) return;
    details.open = false;
    summary.focus();
    event.stopPropagation();
  });
  return { details, summary, panel };
}

const GLYPHS = { heart: "❤️", tear: "😢", laugh: "😂", wow: "😮", fire: "🔥" };

/* One notification as a sentence: who did what to which capsule. Fields may be missing on
   older records, so every part has a plain fallback. */
function sentence(record) {
  const data = record.payload || {};
  const actor = data.actor || (data.username ? { username: data.username, displayName: data.displayName } : null);
  const who = actor ? nameOf(actor) : "Someone";
  const title = data.capsuleTitle;
  const glyph = GLYPHS[data.emoji] || data.emoji || "";
  const parts = [];
  const add = (text, className) => parts.push(className ? el(className === "who" ? "strong" : "em", "", text) : text);
  switch (record.type) {
    case "reaction":
      add(who, "who");
      add(glyph ? ` reacted ${glyph} to ` : " reacted to ");
      if (title) add(title, "title"); else add("your capsule");
      break;
    case "comment":
      add(who, "who");
      add(" commented on ");
      if (title) add(title, "title"); else add("your capsule");
      break;
    case "friend_request":
      add(who, "who");
      add(" sent you a friend request");
      break;
    case "friend_accepted":
      add(who, "who");
      add(" accepted your friend request");
      break;
    case "ready":
      if (data.role === "recipient" && actor) {
        if (title) add(title, "title"); else add("A capsule");
        add(" from ");
        add(who, "who");
        add(" is ready to open");
      } else {
        add("Your capsule ");
        if (title) add(title, "title"); else parts.splice(0, 1, "A capsule of yours");
        add(" is ready to open");
      }
      break;
    case "capsule_member":
      add(who, "who");
      add(data.role === "contributor" ? " added you as a contributor to " : " sent you ");
      if (title) add(title, "title"); else add(data.role === "contributor" ? "a capsule" : "a capsule");
      break;
    default:
      add(record.type.replaceAll("_", " "));
  }
  return { parts, actor };
}

function notificationTarget(record) {
  const data = record.payload || {};
  if (data.capsuleId) return capsuleUrl(data.capsuleId);
  const actor = data.actor || (data.username ? { username: data.username } : null);
  if (record.type === "friend_accepted" && actor) return profileUrl(actor);
  return "friends.html";
}

function notificationMenu() {
  const menu = dropdown("");
  const badge = el("span", "unread-badge");
  badge.hidden = true;
  badge.setAttribute("aria-hidden", "true");
  menu.summary.replaceChildren(icon("bell"), badge);
  menu.summary.setAttribute("aria-label", "Notifications");
  menu.panel.classList.add("notification-panel");
  const list = el("ul", "notification-list");
  const feedback = el("p", "status-line");
  feedback.setAttribute("role", "status");
  let unread = 0;

  function updateCount(count) {
    unread = Math.max(0, count);
    badge.hidden = !unread;
    badge.textContent = unread > 99 ? "99+" : unread;
    menu.summary.setAttribute("aria-label", unread ? `Notifications, ${unread} unread` : "Notifications");
  }

  // Marking read must not block the click: keepalive lets the request finish while the page changes.
  function markRead(record) {
    if (record.read) return;
    record.read = true;
    updateCount(unread - 1);
    requestApi(`/notifications/${encodeURIComponent(record.id)}/read`, { method: "POST", keepalive: true, onUnauthorized: "throw" })
      .catch(() => {});
  }

  function item(record) {
    const entry = el("li", record.read ? "notification" : "notification is-unread");
    const { parts, actor } = sentence(record);
    const anchor = link("", notificationTarget(record), "notification-link");
    const text = el("span", "notification-text");
    text.append(...parts);
    const body = el("span", "notification-body");
    body.append(text, timeTag(record.createdAt));
    anchor.append(actor ? avatar(actor, "sm") : el("span", "notification-dot"), body);
    if (!record.read) anchor.append(el("span", "visually-hidden", " (unread)"));
    anchor.addEventListener("click", () => markRead(record));
    entry.append(anchor);
    return entry;
  }

  async function load() {
    feedback.textContent = "Loading notifications…";
    try {
      const records = await requestApi("/notifications?limit=30");
      list.replaceChildren(...records.map(item));
      feedback.textContent = records.length ? "" : "Nothing new. Friend requests, replies and ready capsules show up here.";
    } catch (error) {
      feedback.textContent = `Couldn’t load notifications. ${error.message}`;
    }
  }

  const mark = button("Mark all as read", async () => {
    mark.disabled = true;
    try {
      await requestApi("/notifications/read-all", { method: "POST" });
      updateCount(0);
      await load();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      mark.disabled = false;
    }
  }, "text-button");
  const head = el("div", "panel-head");
  head.append(el("h2", "", "Notifications"), mark);
  menu.panel.append(head, feedback, list);
  menu.details.addEventListener("toggle", () => { if (menu.details.open) load(); });
  requestApi("/notifications/unread-count", { onUnauthorized: "throw" }).then(({ count }) => updateCount(count)).catch(() => {});
  return menu.details;
}

function themeButton(className) {
  const theme = el("button", `${className} theme-toggle`.trim());
  theme.type = "button";
  theme.id = "theme-toggle";
  const label = el("span", "theme-label");
  theme.append(icon("theme"), label);
  const sync = () => {
    const text = document.documentElement.dataset.theme === "dark" ? "Light theme" : "Dark theme";
    label.textContent = text;
    theme.title = text;
  };
  sync();
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return theme;
}

function renderHeader() {
  signedIn = Boolean(token());
  header.replaceChildren();
  document.querySelector(".mobile-tabs")?.remove();
  document.body.classList.remove("has-tabs");
  const skip = link("Skip to content", "#main", "skip-link");
  const actions = el("div", "nav-actions");
  if (signedIn) {
    const account = dropdown("");
    account.summary.setAttribute("aria-label", "Account menu");
    account.panel.classList.add("account-panel");
    const who = el("div", "account-who");
    const profile = link("Your profile", "profile.html");
    account.panel.append(who, profile, themeButton(""), button("Log out", () => {
      setToken(null);
      location.replace("index.html");
    }, ""));
    account.summary.append(avatar({ username: "?" }, "sm"));
    const create = link("New capsule", "create.html", "button button-small nav-new");
    if (here("create.html")) create.setAttribute("aria-current", "page");
    actions.append(create, notificationMenu(), account.details);
    showUser = (user) => {
      account.summary.replaceChildren(avatar(user, "sm"));
      who.replaceChildren(el("strong", "", nameOf(user)), el("span", "", `@${user.username}`));
      profile.href = profileUrl(user);
    };
    currentUser().then((user) => showUser(user)).catch(() => {});
    header.append(skip, brand(), navigation(navItems, "site-nav desktop-tabs", "Main", false), actions);
    document.body.append(navigation(mobileItems, "mobile-tabs", "Mobile navigation", true));
    document.body.classList.add("has-tabs");
  } else {
    showUser = () => {};
    const onAuthPage = here("login.html") || here("signup.html");
    actions.append(themeButton("text-button"));
    if (!onAuthPage) {
      actions.append(link("Log in", loginUrl()), link("Sign up", loginUrl("signup.html"), "button button-small button-primary"));
    }
    header.append(skip, brand(), actions);
  }
}

let showUser = () => {};
if (header) {
  renderHeader();
  window.addEventListener("profile-updated", (event) => {
    updateCurrentUser(event.detail);
    showUser(event.detail);
  });
  // A page that finds the token stale (for example a public capsule) clears it; redraw as signed out.
  window.addEventListener("session-change", () => { if (signedIn !== Boolean(token())) renderHeader(); });
  document.addEventListener("click", (event) => {
    header.querySelectorAll(".nav-menu[open]").forEach((menu) => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  });
}
