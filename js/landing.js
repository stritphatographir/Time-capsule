import { token } from "./api.js";
import { DEMO_CAPSULE_ID, getExamples } from "./legacy-demo.js";
import { avatar, capsulePostmark, el, envelope, link, postmarkDate, reducedMotion, relativeTime, startTicker } from "./ui.js";
import "./nav.js";

// Sample senders for the static feed preview. They are illustrations, not accounts.
const SENDERS = [{ username: "aru", displayName: "Aru N." }, { username: "sam", displayName: "Sam" }, { username: "nika", displayName: "Nika B." }];

function heroEnvelope() {
  const opens = new Date();
  opens.setFullYear(opens.getFullYear() + 5);
  opens.setHours(9, 0, 0, 0);
  const letter = envelope({ title: "Me in five years", status: "sealed", openAt: opens.toISOString() }, {
    to: "Me, five years from now", from: `Sealed today, opens ${postmarkDate(opens.toISOString())}`, postmarkStyle: "clock",
  });
  if (!reducedMotion()) letter.classList.add("is-striking");
  document.querySelector("#hero-envelope").append(letter);
  startTicker();
}

function examplePostcard(record, index) {
  const card = el("article", "postcard");
  const picture = el("div", "pc-picture");
  const title = el("h3");
  title.append(link(record.title, `capsule.html?id=${encodeURIComponent(record.id)}&demo=1`));
  picture.append(title, el("p", "pc-when", `Written ${postmarkDate(record.createdAt)}`),
    capsulePostmark({ status: "opened", openedAt: new Date(Date.now() - (index + 1) * 5400e3).toISOString() }));
  const message = el("div", "pc-message");
  const sender = SENDERS[index % SENDERS.length];
  const who = el("p", "pc-who");
  who.append(avatar(sender, "sm"), el("strong", "", sender.displayName), el("span", "pc-when", `opened a capsule ${relativeTime(new Date(Date.now() - (index + 1) * 5400e3).toISOString())}`));
  message.append(who, el("p", "pc-excerpt", record.message),
    link("Read this example", `capsule.html?id=${encodeURIComponent(record.id)}&demo=1`, "pc-link"));
  card.append(picture, message);
  return card;
}

if (token()) {
  location.replace("home.html");
} else {
  // Visitors are signed out here: send them through sign-up, then straight into the composer.
  const next = new URL("create.html", location.href).pathname;
  for (const start of document.querySelectorAll("[data-start]")) start.href = `signup.html?${new URLSearchParams({ next })}`;
  heroEnvelope();
  const examples = document.querySelector("#examples");
  getExamples().then((records) => {
    examples.replaceChildren(...records.filter((record) => record.id !== DEMO_CAPSULE_ID).slice(0, 3).map(examplePostcard));
  }).catch((error) => { examples.textContent = error.message; });
}
