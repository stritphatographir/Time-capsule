import { requestApi, requireAuth } from "./api.js";
import { capsuleRow, dateLabel, el, link, nameOf, profileUrl } from "./ui.js";
import "./nav.js";

const feed = document.querySelector("#feed");
const status = document.querySelector("#feed-status");
const more = document.querySelector("#feed-more");
let before = null;
let observer;

function activityRow(activity) {
  const article = el("article", "activity-row");
  const headline = el("p");
  headline.append(link(nameOf(activity.actor), profileUrl(activity.actor)));
  if (activity.type === "friends" && activity.friend) {
    headline.append(" became friends with ", link(nameOf(activity.friend), profileUrl(activity.friend)), ".");
  } else {
    headline.append(activity.type === "opened" ? " opened a capsule." : " sealed a capsule.");
  }
  article.append(headline, el("small", "field-hint", dateLabel(activity.createdAt)));
  if (activity.capsule) article.append(capsuleRow(activity.capsule));
  return article;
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
    const hasMore = nextBefore != null && nextBefore !== before;
    before = nextBefore;
    more.hidden = !hasMore;
    status.textContent = !feed.children.length ? "Your feed is empty. Add friends to see their capsule activity."
      : hasMore ? "" : "You’re caught up.";
    more.textContent = "Load more";
    if (hasMore) observer?.observe(more);
  } catch (error) {
    status.textContent = `Couldn’t load the feed. ${error.message}`;
    more.textContent = "Retry";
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
