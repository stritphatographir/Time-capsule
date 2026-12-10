// "On this day": events from Wikipedia under an opened letter.
import { el } from "./ui.js";

let loadedFor = null;

function formatYear(year) {
  return year < 0 ? `${Math.abs(year)} BC` : String(year);
}

// The list sits under a personal letter, so wars, crashes and killings stay out of it.
const GRIM = /\b(massacre|kill|murder|assassinat|execut|genocide|terror|bomb|war|battle|attack|invad|invasion|crash|disaster|earthquake|famine|pandemic|epidemic|shooting|shoot|suicide|hostage|rape|destroy|fire|sinks|sank|flood|explo|arrest|died|dies|dead|death)/i;

// Берём события с равными интервалами по списку, от самого раннего до самого позднего.
function pickEvents(events) {
  const sorted = events.filter((event) => !GRIM.test(event.text)).sort((a, b) => a.year - b.year);
  if (sorted.length <= 4) return sorted;
  return [0, 1, 2, 3].map((i) => sorted[Math.floor((i * (sorted.length - 1)) / 3)]);
}

function buildEvent(event) {
  const item = el("li", "history-item");
  item.append(el("span", "history-year", formatYear(event.year)));

  const text = el("div");
  text.append(el("p", "history-text", event.text));

  const page = event.pages && event.pages[0];
  const url = page && page.content_urls && page.content_urls.desktop && page.content_urls.desktop.page;
  if (url && url.startsWith("https://en.wikipedia.org/")) {
    const anchor = el("a", "", "Read on Wikipedia");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener";
    text.append(anchor);
  }

  item.append(text);
  return item;
}

/** Fill `box` with events from Wikipedia for the day and month of `iso`. */
export async function showOnThisDay(box, iso) {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const key = `${month}-${day}`;

  if (loadedFor === key) {
    box.hidden = false;
    return;
  }
  loadedFor = key;

  const dayLabel = date.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  box.hidden = false;
  box.replaceChildren(el("h2", "", `Also on ${dayLabel}`));

  const body = el("div", "history-body");
  body.append(el("p", "loading", "Looking through the archives…"));
  box.append(body);

  try {
    const response = await fetch(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${month}/${day}`);
    if (!response.ok) {
      throw new Error(`Wikipedia answered with status ${response.status}.`);
    }

    const data = await response.json();
    const events = pickEvents(data.events || []);
    body.replaceChildren();

    if (events.length === 0) {
      body.append(el("p", "field-hint", "No events found for this day."));
      return;
    }

    const list = el("ul", "history-list");
    events.forEach((event) => list.append(buildEvent(event)));
    body.append(list, el("p", "history-source", "Source: Wikipedia"));
  } catch (error) {
    loadedFor = null; // чтобы можно было повторить
    body.replaceChildren(el("p", "field-hint", `Couldn’t load events for this day. ${error.message}`));
    const retry = el("button", "button button-secondary", "Try again");
    retry.addEventListener("click", () => showOnThisDay(box, iso));
    body.append(retry);
  }
}
