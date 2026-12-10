import { requestApi, requireAuth } from "./api.js";
import {
  avatar, avatarStack, capsulePicture, capsuleUrl, dateLabel, el, emptyState, link, nameOf, profileUrl, REACTIONS, startTicker, timeTag,
} from "./ui.js";
import "./nav.js";

const feed = document.querySelector("#feed");
const status = document.querySelector("#feed-status");
const more = document.querySelector("#feed-more");
let before = null;
let observer;

function who(activity, verb) {
  const line = el("span", "pc-line");
  line.append(link(nameOf(activity.actor), profileUrl(activity.actor), "pc-name"), ` ${verb}`);
  const row = el("p", "pc-who");
  row.append(avatar(activity.actor, "sm"), line, timeTag(activity.createdAt));
  return row;
}

// "Only you" marks private capsules: they show in your own feed but nobody else's.
function privacyBadge(capsule) {
  if (capsule.visibility !== "private") return null;
  const badge = el("span", "only-you", "Only you");
  badge.title = "Private: only you and the people it’s addressed to can see this.";
  return badge;
}

function reactionSummary(capsule) {
  const counts = capsule.reactionCounts || {};
  if (!REACTIONS.some(([key]) => counts[key])) return null;
  const summary = el("span", "reaction-summary");
  for (const [key, glyph, label] of REACTIONS) {
    if (!counts[key]) continue;
    const item = el("span", "", `${glyph} ${counts[key]}`);
    item.setAttribute("aria-label", `${label}: ${counts[key]}`);
    summary.append(item);
  }
  return summary;
}

function openedCard(activity) {
  const { capsule } = activity;
  const card = el("article", "feed-item");
  const body = el("div");
  const title = el("h2");
  title.append(link(capsule.title, capsuleUrl(capsule.id)));
  body.append(who(activity, "opened a capsule"), title);
  if (capsule.message) body.append(el("p", "pc-excerpt", capsule.message));
  const foot = el("div", "pc-foot");
  const reactions = reactionSummary(capsule);
  if (reactions) foot.append(reactions);
  if (capsule.commentCount) foot.append(el("span", "", capsule.commentCount === 1 ? "1 comment" : `${capsule.commentCount} comments`));
  foot.append(link("Read it", capsuleUrl(capsule.id), "pc-link"));
  const badge = privacyBadge(capsule);
  if (badge) foot.append(badge);
  body.append(foot);
  card.append(capsulePicture({ ...capsule, status: "opened" }, "thumb"), body);
  return card;
}

function sealedCard(activity) {
  const { capsule } = activity;
  const card = el("article", "feed-item");
  const body = el("div");
  const title = el("h2");
  // A friend's sealed capsule is only a title to look at: its page stays closed to everyone it isn't addressed to.
  title.append(capsule.myRole === "viewer" ? capsule.title : link(capsule.title, capsuleUrl(capsule.id)));
  const note = capsule.status === "opened" ? "It has since been opened."
    : capsule.status === "ready" ? "Its day has come. It’s waiting to be opened."
      : capsule.openAt ? `Nobody can read it until ${dateLabel(capsule.openAt)}.` : "The opening date is a secret.";
  body.append(who(activity, "sealed a capsule"), title, el("p", "feed-note", note));
  const badge = privacyBadge(capsule);
  if (badge) body.append(badge);
  card.append(capsulePicture(capsule, "thumb"), body);
  return card;
}

function activityRow(activity) {
  if (activity.type === "friends" && activity.friend) {
    const row = el("article", "feed-friends");
    const text = el("p", "pc-line");
    text.append(link(nameOf(activity.actor), profileUrl(activity.actor)), " and ",
      link(nameOf(activity.friend), profileUrl(activity.friend)), " are now friends.");
    row.append(avatarStack([activity.actor, activity.friend]), text, timeTag(activity.createdAt));
    return row;
  }
  if (activity.type === "opened" && activity.capsule) return openedCard(activity);
  if (activity.capsule) return sealedCard(activity);
  const row = el("article", "feed-friends");
  row.append(who(activity, activity.type === "opened" ? "opened a capsule" : "sealed a capsule"));
  return row;
}

async function load() {
  if (more.disabled || more.hidden) return;
  observer?.unobserve(more);
  more.disabled = true;
  status.textContent = "Loading activity…";
  try {
    const params = new URLSearchParams({ limit: 20 });
    if (before !== null) params.set("before", before);
    const { items, nextBefore } = await requestApi(`/feed?${params}`);
    feed.append(...items.map(activityRow));
    startTicker();
    const hasMore = nextBefore != null && nextBefore !== before;
    before = nextBefore;
    more.hidden = !hasMore;
    if (!feed.children.length) {
      feed.append(emptyState("Your feed is empty. Add friends to see the capsules they seal and open.", link("Find friends", "friends.html")));
      status.textContent = "";
    } else status.textContent = hasMore ? "" : "You’re all caught up.";
    more.textContent = "Load more";
    if (hasMore) observer?.observe(more);
  } catch (error) {
    status.textContent = `Couldn’t load the feed. ${error.message}`;
    more.textContent = "Try again";
  } finally {
    more.disabled = false;
  }
}

if (requireAuth()) {
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    }, { rootMargin: "160px" });
  }
  more.addEventListener("click", load);
  load();
}
