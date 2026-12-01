// Legacy demo capsules: the bundled examples (capsules.json) and letters an older
// version saved in this browser's localStorage. None of this talks to the API.

export const DEMO_CAPSULE_ID = "demo";

export async function getExamples() {
  const response = await fetch("capsules.json");
  if (!response.ok) throw new Error(`Couldn’t load the example capsules (${response.status}).`);
  return response.json();
}

export function getBrowserCapsules() {
  try {
    const saved = JSON.parse(localStorage.getItem("capsules") || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

// Старые отметки об открытии ищем по тому же ключу.
const brokenKey = (id) => `capsule-broken:${id}`;

function wasBroken(capsule) {
  if (capsule.demo) return false;
  try {
    return localStorage.getItem(brokenKey(capsule.id)) === "1";
  } catch {
    return false;
  }
}

function browserCapsuleStatus(capsule) {
  if (Date.parse(capsule.openAt) <= Date.now()) {
    return wasBroken(capsule) ? "opened" : "ready";
  }
  return "sealed";
}

export function applyLock(capsule) {
  const status = browserCapsuleStatus(capsule);
  if (status === "opened") return { ...capsule, status };
  const { message, song, prediction, notes, media, ...metadata } = capsule;
  return { ...metadata, status };
}

async function findBrowserCapsule(id, demoOpenAt) {
  const examples = await getExamples();
  const example = examples.find((item) => String(item.id) === id);
  if (example && demoOpenAt) {
    return { ...example, openAt: demoOpenAt, demo: true };
  }
  if (example?.id === DEMO_CAPSULE_ID) return null;
  return example ?? getBrowserCapsules().find((item) => String(item.id) === id);
}

/** A bundled example or an old browser-saved capsule, locked until its date. */
export async function getDemoCapsule(id, demoOpenAt = null) {
  const capsule = await findBrowserCapsule(id, demoOpenAt);
  return capsule ? applyLock(capsule) : null;
}

export async function openDemoCapsule(id, demoOpenAt = null) {
  const capsule = await findBrowserCapsule(id, demoOpenAt);
  if (!capsule) throw new Error("We couldn’t find this capsule.");
  if (browserCapsuleStatus(capsule) === "sealed") {
    throw new Error("The opening date hasn’t arrived yet.");
  }

  if (!capsule.demo) {
    try {
      localStorage.setItem(brokenKey(capsule.id), "1");
    } catch {
      // Если браузер не даёт записать отметку, письмо всё равно откроется в этой вкладке.
    }
  }
  return { ...capsule, status: "opened" };
}
