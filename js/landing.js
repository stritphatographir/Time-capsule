import { token } from "./api.js";
import { DEMO_CAPSULE_ID, getExamples } from "./legacy-demo.js";
import { capsuleCard, el } from "./ui.js";
import "./nav.js";

const examples = document.getElementById("examples");

function exampleLetter(record) {
  const card = capsuleCard({ ...record, status: "opened" }, {
    href: `capsule.html?id=${encodeURIComponent(record.id)}&demo=1`,
    from: null,
    extra: el("p", "handwritten", record.message),
  });
  card.classList.add("example");
  return card;
}

if (token()) {
  location.replace("home.html");
} else {
  getExamples().then((records) => {
    examples.replaceChildren(...records.filter((record) => record.id !== DEMO_CAPSULE_ID).slice(0, 3).map(exampleLetter));
  }).catch((error) => { examples.textContent = error.message; });
}
