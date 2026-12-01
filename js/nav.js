import { loginUrl, requestApi, setToken, token } from "./api.js";
import { avatar, button, capsuleUrl, dateLabel, el, link, profileUrl } from "./ui.js";

const header = document.querySelector("#site-header");
const signedIn = Boolean(token());
const navItems = [["Home", "home.html"], ["Feed", "feed.html"], ["Friends", "friends.html"], ["New capsule", "create.html"]];

function navigation(className, label) {
  const nav = el("nav", className);
  nav.setAttribute("aria-label", label);
  for (const [text, href] of navItems) {
    const item = link(text, href);
    if (location.pathname.endsWith("/" + href)) item.setAttribute("aria-current", "page");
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

function notificationMenu() {
  const menu = dropdown("Notifications");
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(icon.namespaceURI, "path");
  path.setAttribute("d", "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0");
  icon.append(path);
  const badge = el("span", "unread-badge");
  badge.hidden = true;
  menu.summary.replaceChildren(icon, badge);
  menu.summary.setAttribute("aria-label", "Notifications");
  const list = el("div", "notification-list");
  const feedback = el("p", "field-hint");
  feedback.setAttribute("role", "status");
  const captions = {
    friend_request: "New friend request",
    friend_accepted: "Friend request accepted",
    ready: "A capsule is ready to open",
    comment: "New comment on your capsule",
    reaction: "New reaction to your capsule",
  };

  function updateCount(count) {
    badge.hidden = !count;
    badge.textContent = count > 99 ? "99+" : count;
    menu.summary.setAttribute("aria-label", count ? `Notifications, ${count} unread` : "Notifications");
  }

  async function load() {
    feedback.textContent = "Loading notifications…";
    try {
      const records = await requestApi("/notifications?limit=30");
      list.replaceChildren(...records.map((record) => {
        const membership = record.payload?.role === "contributor"
          ? "You were invited to contribute" : "A capsule was sent to you";
        const text = record.type === "capsule_member" ? membership
          : captions[record.type] || record.type.replaceAll("_", " ");
        const target = record.payload?.capsuleId;
        const entry = el("article", record.read ? "" : "notification-unread");
        entry.append(target ? link(text, capsuleUrl(target)) : link(text, "friends.html"),
          el("small", "field-hint", dateLabel(record.createdAt)));
        return entry;
      }));
      feedback.textContent = records.length ? "" : "No notifications yet.";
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
  menu.panel.append(el("h2", "", "Notifications"), mark, feedback, list);
  menu.details.addEventListener("toggle", () => { if (menu.details.open) load(); });
  requestApi("/notifications/unread-count").then(({ count }) => updateCount(count)).catch(() => {});
  return menu.details;
}

if (header) {
  const skip = link("Skip to content", "#main", "skip-link");
  const brand = link("Time Capsule", signedIn ? "home.html" : "index.html", "brand");
  const actions = el("div", "nav-actions");
  const theme = el("button", "", "Dark theme");
  theme.type = "button";
  theme.id = "theme-toggle";
  if (signedIn) {
    const account = dropdown("Account");
    account.summary.setAttribute("aria-label", "Account menu");
    const profile = link("Profile", "profile.html");
    account.panel.append(profile, theme, button("Log out", () => {
      setToken(null);
      location.replace("index.html");
    }, "text-button"));
    actions.append(notificationMenu(), account.details);
    const showUser = (user) => {
      account.summary.replaceChildren(avatar(user));
      profile.href = profileUrl(user);
    };
    requestApi("/auth/me").then(showUser).catch(() => {});
    window.addEventListener("profile-updated", (event) => showUser(event.detail));
    header.append(skip, brand, navigation("site-nav desktop-tabs", "Main"), actions);
    document.body.append(navigation("mobile-tabs", "Mobile navigation"));
  } else {
    actions.append(link("Log in", location.pathname.endsWith("/capsule.html") ? loginUrl() : "login.html"), theme);
    header.append(skip, brand, actions);
  }
  document.addEventListener("click", (event) => {
    header.querySelectorAll(".nav-menu[open]").forEach((menu) => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  });
}
