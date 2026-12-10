// Dig the capsule up: the one big moment of the product.
// Hold the button (or the capsule) until the cap gives way. It pops off, light fills the
// screen, and the letter unrolls into the opened page.

import { el, reducedMotion } from "./ui.js";

const HOLD_MS = 900;
const SOUND_KEY = "capsule-sound";

/* ---------- Sound: synthesised, no files, only after a gesture ---------- */
let audio = null;
function soundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
export function soundToggle() {
  const toggle = el("button", "sound-toggle");
  toggle.type = "button";
  const sync = () => { toggle.textContent = soundOn() ? "Turn sound off" : "Turn sound on"; };
  toggle.addEventListener("click", () => {
    try {
      localStorage.setItem(SOUND_KEY, soundOn() ? "off" : "on");
    } catch {
      // Without storage the sound stays on.
    }
    sync();
  });
  sync();
  return toggle;
}
function context() {
  if (!soundOn()) return null;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    return audio;
  } catch {
    return null;
  }
}
/* One decaying note. `to` bends the pitch on the way out. */
function note(ctx, { at = 0, from, to = from, length, volume, type = "sine" }) {
  const start = ctx.currentTime + at;
  const wave = ctx.createOscillator();
  const gain = ctx.createGain();
  wave.type = type;
  wave.frequency.setValueAtTime(from, start);
  wave.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  wave.connect(gain).connect(ctx.destination);
  wave.start(start);
  wave.stop(start + length + 0.05);
}
function playPop() {
  const ctx = context();
  if (!ctx) return;
  note(ctx, { from: 180, to: 720, length: 0.11, volume: 0.35 }); // the cap
  [523, 659, 784, 1047, 1319].forEach((pitch, i) => note(ctx, { at: 0.16 + i * 0.07, from: pitch, length: 1.1, volume: 0.09, type: "triangle" }));
}

/* ---------- The gesture ---------- */
export function holdButton() {
  const control = el("button", "button button-primary hold-button");
  control.type = "button";
  const fill = el("span", "hold-fill");
  fill.setAttribute("aria-hidden", "true");
  control.append(fill, el("span", "hold-label", "Hold to dig it up"));
  return control;
}

/** Calls onOpen once: after a hold on `control` or `hollow`, or two presses of `control` (keyboard). */
export function holdToOpen({ control, hollow, hint, onOpen }) {
  const label = control.querySelector(".hold-label");
  const defaultLabel = label.textContent;
  const defaultHint = hint.textContent;
  const still = reducedMotion();
  let done = false;
  let held = false;
  let armed = false;
  let armTimer = null;
  let frame = null;

  function pull(amount) {
    hollow.style.setProperty("--pull", still ? 0 : amount);
    hollow.style.setProperty("--shake", still ? 0 : Math.sin(performance.now() / 24) * amount * 3);
    control.style.setProperty("--pull", amount);
  }
  function release() {
    cancelAnimationFrame(frame);
    hollow.classList.remove("is-pulling");
    if (!done) pull(0);
  }
  function disarm() {
    clearTimeout(armTimer);
    armed = false;
    label.textContent = defaultLabel;
    hint.textContent = defaultHint;
  }
  function fire() {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    clearTimeout(armTimer);
    control.classList.add("is-done");
    onOpen();
  }

  for (const target of [control, hollow]) {
    target.addEventListener("pointerdown", (event) => {
      if (done || event.button !== 0) return;
      context();
      held = false;
      target.setPointerCapture(event.pointerId);
      hollow.classList.add("is-pulling");
      const start = performance.now();
      const step = (now) => {
        const amount = Math.min(1, Math.max(0, now - start) / HOLD_MS);
        pull(amount);
        if (amount < 1) frame = requestAnimationFrame(step);
        else {
          held = true;
          fire();
        }
      };
      frame = requestAnimationFrame(step);
    });
    for (const type of ["pointerup", "pointercancel"]) target.addEventListener(type, release);
    target.addEventListener("contextmenu", (event) => event.preventDefault());
  }
  control.addEventListener("click", () => {
    if (done || held) return;
    context();
    if (armed) {
      fire();
      return;
    }
    armed = true;
    label.textContent = "Press again";
    hint.textContent = "One more press digs it up.";
    armTimer = setTimeout(disarm, 4000);
  });

  return {
    reset() {
      done = held = false;
      control.classList.remove("is-done");
      disarm();
      release();
    },
  };
}

/* ---------- The sequence ---------- */
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const SCRAPS = ["#E4572E", "#FFC53D", "#A0D2DE", "#FFF6E4", "#367867", "#DE5F86"];

/* Paper scraps thrown up from (x, y). They live on a fixed layer, so the page never grows a scrollbar. */
function throwScraps(layer, x, y) {
  for (let i = 0; i < 26; i += 1) {
    const scrap = el("span", "burst-scrap");
    const size = 7 + Math.random() * 9;
    scrap.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size * 0.6}px;background:${SCRAPS[i % SCRAPS.length]}`;
    layer.append(scrap);
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const reach = 140 + Math.random() * 320;
    const across = Math.cos(angle) * reach;
    const up = Math.sin(angle) * reach;
    const spin = (Math.random() - 0.5) * 1100;
    scrap.animate([
      { transform: "none", easing: "cubic-bezier(.1, .7, .4, 1)" },
      { transform: `translate(${across}px, ${up}px) rotate(${spin / 2}deg)`, offset: 0.45, easing: "cubic-bezier(.5, 0, .9, .6)" },
      { transform: `translate(${across * 1.35}px, ${up + 620}px) rotate(${spin}deg)` },
    ], { duration: 1500 + Math.random() * 600, fill: "forwards" });
  }
}

/**
 * stage:   the element that holds the hollow
 * opening: a promise for the opened capsule (the API call, already running)
 * reveal:  renders the opened view and returns { root, letter, items, after }
 */
export async function playDigUp({ stage, opening, reveal }) {
  if (reducedMotion()) {
    const capsule = await opening;
    await stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }).finished;
    const view = reveal(capsule);
    view.root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease-out" });
    view.after();
    return capsule;
  }

  const sprite = stage.querySelector(".sprite");
  const cap = stage.querySelector(".sprite-cap");
  const box = sprite.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height * 0.2;
  const layer = el("div", "burst-layer");
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);

  playPop();
  throwScraps(layer, x, y);
  // A copy of the cap flies off above everything; the real one only disappears.
  const flying = cap.cloneNode();
  flying.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  layer.append(flying);
  cap.style.visibility = "hidden";
  flying.animate([
    { transform: "none", easing: "cubic-bezier(.1, .7, .4, 1)" },
    { transform: `translate(90px, ${-box.top - 40}px) rotate(160deg)`, offset: 0.5, easing: "cubic-bezier(.5, 0, .9, .6)" },
    { transform: `translate(190px, ${innerHeight}px) rotate(380deg)` },
  ], { duration: 1500, fill: "forwards" });

  const size = Math.hypot(innerWidth, innerHeight) * 2.6;
  const light = el("div", "burst-light");
  light.style.cssText = `left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px`;
  layer.prepend(light);
  const flood = light.animate([
    { transform: "scale(.02)", opacity: 0.9 },
    { transform: "scale(1)", opacity: 1 },
  ], { duration: 780, delay: 160, easing: "cubic-bezier(.6, 0, .3, 1)", fill: "both" });

  let capsule;
  try {
    [capsule] = await Promise.all([opening, flood.finished]);
  } catch (error) {
    layer.remove();
    cap.style.visibility = "";
    throw error;
  }

  // Behind the light the page has changed. It fades, and the letter unrolls.
  const view = reveal(capsule);
  window.scrollTo({ top: 0, behavior: "instant" });
  await nextFrame();
  light.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 650, easing: "ease-out", fill: "forwards" })
    .finished.then(() => light.remove());
  setTimeout(() => layer.remove(), 2400);
  const { letter } = view;
  const unroll = letter.animate([
    { transform: "translateY(60px) scale(.86)", clipPath: "inset(0 0 82% 0 round 6px)" },
    { transform: "none", clipPath: "inset(0 0 0 0 round 6px)" },
  ], { duration: 1000, easing: "cubic-bezier(.3, 0, .1, 1)" });
  for (const part of view.items) {
    part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 750, easing: "ease-out", fill: "backwards" });
  }
  await unroll.finished;
  view.after();
  return capsule;
}
