import { requestApi, requireAuth } from "./api.js";
import {
  avatar, capsulePostmark, capsuleUrl, el, emptyState, link, nameOf, profileUrl, stamp, startTicker, timeTag,
} from "./ui.js";
import { REACTIONS } from "./capsule-social.js";
import "./nav.js";

const feed = document.querySelector("#feed");
const status = document.querySelector("#feed-status");
const more = document.querySelector("#feed-more");
let before = null;
let observer;

function who(activity, verb) {
  const line = el("p", "pc-who");
  line.append(avatar(activity.actor, "sm"), link(nameOf(activity.actor), profileUrl(activity.actor), "pc-name"), ` ${verb}`);
  line.append(timeTag(activity.createdAt));
  return line;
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
  const card = el("article", "postcard");
  const picture = el("div", "pc-picture");
  const title = el("h3");
  title.append(link(capsule.title, capsuleUrl(capsule.id)));
  picture.append(title, capsulePostmark({ ...capsule, status: "opened" }));
  const badge = privacyBadge(capsule);
  if (badge) picture.append(badge);
  const message = el("div", "pc-message");
  message.append(who(activity, "opened a capsule"));
  if (capsule.message) message.append(el("p", "pc-excerpt", capsule.message));
  const foot = el("div", "pc-foot");
  const reactions = reactionSummary(capsule);
  if (reactions) foot.append(reactions);
  if (capsule.commentCount) foot.append(el("span", "", capsule.commentCount === 1 ? "1 comment" : `${capsule.commentCount} comments`));
  foot.append(link("Read it", capsuleUrl(capsule.id), "pc-link"));
  message.append(foot);
  card.append(picture, message);
  return card;
}

function sealedCard(activity) {
  const card = el("article", "feed-sealed");
  const text = el("div", "feed-sealed-text");
  text.append(who(activity, "sealed a capsule"));
  const { capsule } = activity;
  const note = capsule.status === "opened" ? "It has since been opened."
    : capsule.status === "ready" ? "Its day has come. It’s waiting for someone to break the seal."
      : capsule.openAt ? "Nobody can read it until the date on the postmark." : "The opening date is a secret.";
  text.append(el("p", "feed-sealed-note", note));
  const badge = privacyBadge(capsule);
  if (badge) text.append(badge);
  card.append(text, stamp(capsule, { size: "sm", from: null }));
  return card;
}

function activityRow(activity) {
  if (activity.type === "friends" && activity.friend) {
    const row = el("article", "feed-friends");
    const faces = el("span", "avatar-stack");
    faces.append(avatar(activity.actor, "sm"), avatar(activity.friend, "sm"));
    const text = el("p");
    text.append(link(nameOf(activity.actor), profileUrl(activity.actor)), " and ",
      link(nameOf(activity.friend), profileUrl(activity.friend)), " are now friends.");
    row.append(faces, text, timeTag(activity.createdAt));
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
