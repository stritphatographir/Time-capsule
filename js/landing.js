import { DEMO_CAPSULE_ID, getExamples, token } from "./api.js";
import { dateLabel, el, link } from "./ui.js";
import "./nav.js";

if (token()) {
  location.replace("home.html");
} else {
  const examples = document.querySelector("#examples");
  getExamples().then((records) => {
    examples.replaceChildren(...records.filter((record) => record.id !== DEMO_CAPSULE_ID).map((record) => {
      const letter = el("article", "example-letter");
      const heading = el("h3", "", record.title);
      const quote = el("blockquote", "", record.message);
      letter.append(el("p", "field-hint", dateLabel(record.createdAt)), heading, quote,
        link("Open this example", `capsule.html?id=${encodeURIComponent(record.id)}&demo=1`));
      return letter;
    }));
  }).catch((error) => { examples.textContent = error.message; });
}
