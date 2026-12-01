export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function link(text, href, className) {
  const node = el("a", className, text);
  node.href = href;
  return node;
}

export function button(text, action, className = "button button-secondary") {
  const node = el("button", className, text);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

export const nameOf = (user) => user?.displayName || user?.username || "Someone";
export const profileUrl = (user) => `profile.html?u=${encodeURIComponent(user.username)}`;
export const capsuleUrl = (id) => `capsule.html?id=${encodeURIComponent(String(id).startsWith("api:") ? id : `api:${id}`)}`;
export const dateLabel = (iso) => iso && Number.isFinite(Date.parse(iso))
  ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso)) : "";

export function avatar(user) {
  const fallback = el("span", "avatar", nameOf(user).slice(0, 2).toUpperCase());
  if (!user?.avatarUrl) return fallback;
  try {
    const url = new URL(user.avatarUrl, location.origin);
    if (!["http:", "https:"].includes(url.protocol)) return fallback;
    const img = el("img", "avatar");
    img.alt = "";
    img.src = url.href;
    img.addEventListener("error", () => img.replaceWith(fallback), { once: true });
    return img;
  } catch {
    return fallback;
  }
}

export function person(user) {
  const anchor = link(nameOf(user), profileUrl(user), "person");
  anchor.prepend(avatar(user));
  if (user.displayName && user.displayName !== user.username) {
    anchor.append(el("small", "field-hint", `@${user.username}`));
  }
  return anchor;
}

export function capsuleRow(capsule, href = capsuleUrl(capsule.id)) {
  const row = el("article", "archive-row");
  const title = el("h3");
  title.append(link(capsule.title, href));
  const date = capsule.status === "opened" && capsule.openedAt
    ? `Opened ${dateLabel(capsule.openedAt)}`
    : capsule.mystery && !capsule.openAt ? "Opening date is a mystery" : dateLabel(capsule.openAt);
  row.append(title, el("p", "field-hint", [capsule.status, date].filter(Boolean).join(" / ")));
  return row;
}

export function showList(target, records, render, empty) {
  target.replaceChildren(...(records.length ? records.map(render) : [el("p", "field-hint", empty)]));
}
