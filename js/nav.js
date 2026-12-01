import { loginUrl, requestApi, setToken, token } from "./api.js";
import { avatar, button, capsuleUrl, el, icon, link, nameOf, profileUrl, timeTag } from "./ui.js";

const header = document.querySelector("#site-header");
const signedIn = Boolean(token());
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

function notificationMenu() {
  const menu = dropdown("");
  const badge = el("span", "unread-badge");
  badge.hidden = true;
  menu.summary.replaceChildren(icon("bell"), badge);
  menu.summary.setAttribute("aria-label", "Notifications");
  const list = el("div", "notification-list");
  const feedback = el("p", "status-line");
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
          ? "You were invited to contribute to a capsule" : "A capsule was sent to you";
        const text = record.type === "capsule_member" ? membership
          : captions[record.type] || record.type.replaceAll("_", " ");
        const target = record.payload?.capsuleId;
        const entry = el("article", record.read ? "notification" : "notification is-unread");
        entry.append(target ? link(text, capsuleUrl(target)) : link(text, "friends.html"), timeTag(record.createdAt));
        return entry;
      }));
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
  requestApi("/notifications/unread-count").then(({ count }) => updateCount(count)).catch(() => {});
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

if (header) {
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
    const showUser = (user) => {
      account.summary.replaceChildren(avatar(user, "sm"));
      who.replaceChildren(el("strong", "", nameOf(user)), el("span", "", `@${user.username}`));
      profile.href = profileUrl(user);
    };
    requestApi("/auth/me").then(showUser).catch(() => {});
    window.addEventListener("profile-updated", (event) => showUser(event.detail));
    header.append(skip, brand(), navigation(navItems, "site-nav desktop-tabs", "Main", false), actions);
    document.body.append(navigation(mobileItems, "mobile-tabs", "Mobile navigation", true));
    document.body.classList.add("has-tabs");
  } else {
    const onAuthPage = here("login.html") || here("signup.html");
    actions.append(themeButton("text-button"));
    if (!onAuthPage) {
      actions.append(link("Log in", here("capsule.html") ? loginUrl() : "login.html"),
        link("Sign up", "signup.html", "button button-small button-primary"));
    }
    header.append(skip, brand(), actions);
  }
  document.addEventListener("click", (event) => {
    header.querySelectorAll(".nav-menu[open]").forEach((menu) => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  });
}
