// Break the seal: the one cinematic moment of the product.
// Beats: hold to build tension, the wax seal cracks and bursts, the flap lifts,
// the letter slides out and settles full size, then the contents arrive.
// Only transform and opacity animate (plus one small canvas), so it stays smooth on phones.

import { el, reducedMotion, svg } from "./ui.js";

const HOLD_MS = 800;
const SOUND_KEY = "capsule-sound";

/* ---------- The wax seal on the flap ---------- */
export function waxSeal() {
  const seal = el("div", "wax-seal");
  seal.setAttribute("aria-hidden", "true");
  const face = el("div", "wax-face");
  face.append(el("span", "wax-mark", "TC"));
  seal.append(face, crackLines());
  return seal;
}

// Three cracks from the centre, along the edges of the three pieces.
const CRACKS = ["M50 50 L44 38 L49 27 L42 14 L45 2", "M50 50 L62 56 L70 52 L84 62 L98 60", "M50 50 L46 63 L35 70 L32 84 L22 96"];
const PIECES = [
  "polygon(50% 50%, 45% 2%, 0 0, 0 100%, 22% 96%, 32% 84%, 35% 70%, 46% 63%)",
  "polygon(50% 50%, 45% 2%, 100% 0, 100% 60%, 98% 60%, 84% 62%, 70% 52%, 62% 56%)",
  "polygon(50% 50%, 62% 56%, 70% 52%, 84% 62%, 98% 60%, 100% 100%, 22% 96%, 32% 84%, 35% 70%, 46% 63%)",
];
function crackLines() {
  const lines = svg("svg", { viewBox: "0 0 100 100", class: "wax-cracks", "aria-hidden": "true" });
  for (const d of CRACKS) lines.append(svg("path", { d, pathLength: 1 }));
  return lines;
}

/* ---------- Sound: synthesised, no files, only after a gesture ---------- */
let audio = null;
export function soundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
export function soundToggle() {
  const toggle = el("button", "sound-toggle");
  toggle.type = "button";
  const sync = () => {
    toggle.setAttribute("aria-pressed", String(soundOn()));
    toggle.textContent = soundOn() ? "Sound on" : "Sound off";
  };
  toggle.addEventListener("click", () => {
    try {
      localStorage.setItem(SOUND_KEY, soundOn() ? "off" : "on");
    } catch {
      // Without storage the choice lasts for this page only.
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
function noise(ctx, seconds, shape) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * shape(i / data.length);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  return source;
}
function playCrack() {
  const ctx = context();
  if (!ctx) return;
  const now = ctx.currentTime;
  const snap = noise(ctx, 0.14, (t) => Math.pow(1 - t, 6));
  const high = ctx.createBiquadFilter();
  high.type = "highpass";
  high.frequency.value = 1400;
  const snapGain = ctx.createGain();
  snapGain.gain.value = 0.55;
  snap.connect(high).connect(snapGain).connect(ctx.destination);
  const thump = ctx.createOscillator();
  thump.frequency.setValueAtTime(120, now);
  thump.frequency.exponentialRampToValueAtTime(45, now + 0.16);
  const thumpGain = ctx.createGain();
  thumpGain.gain.setValueAtTime(0.5, now);
  thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
  thump.connect(thumpGain).connect(ctx.destination);
  snap.start(now);
  thump.start(now);
  thump.stop(now + 0.22);
}
function playTear(delay = 0) {
  const ctx = context();
  if (!ctx) return;
  // Paper tears in small uneven bursts.
  let gate = 1;
  const tear = noise(ctx, 0.55, (t) => {
    if (Math.random() < 0.004) gate = 0.25 + Math.random() * 0.75;
    return gate * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t * 0.6);
  });
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 2600;
  band.Q.value = 0.7;
  const gain = ctx.createGain();
  gain.gain.value = 0.32;
  tear.connect(band).connect(gain).connect(ctx.destination);
  tear.start(ctx.currentTime + delay);
}

/* ---------- Hold to break ---------- */
// Calls onBreak once, after a 0.8 s press and hold, or after two presses (keyboard and fallback).
export function holdToBreak(control, hint, onBreak) {
  let timer = null;
  let armed = false;
  let armTimer = null;
  let done = false;
  let held = false;
  const ring = control.querySelector(".hold-ring");
  const label = control.querySelector(".break-label");
  const stage = control.closest(".seal-stage");
  const defaultLabel = label.textContent;
  const defaultHint = hint.textContent;

  function fire() {
    if (done) return;
    done = true;
    clearTimeout(timer);
    clearTimeout(armTimer);
    control.classList.remove("is-holding");
    control.classList.add("is-done");
    stage?.classList.remove("is-holding");
    onBreak();
  }
  function cancel() {
    clearTimeout(timer);
    control.classList.remove("is-holding");
    stage?.classList.remove("is-holding");
  }
  control.addEventListener("pointerdown", (event) => {
    if (done || event.button !== 0) return;
    context();
    held = false;
    control.setPointerCapture?.(event.pointerId);
    control.classList.add("is-holding");
    stage?.classList.add("is-holding");
    timer = setTimeout(() => { held = true; fire(); }, HOLD_MS);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) control.addEventListener(type, () => { if (!done) cancel(); });
  control.addEventListener("contextmenu", (event) => event.preventDefault());
  control.addEventListener("click", () => {
    if (done || held) return;
    context();
    if (armed) {
      fire();
      return;
    }
    armed = true;
    control.classList.add("is-armed");
    label.textContent = "Press again to open";
    hint.textContent = "One more press breaks the seal.";
    armTimer = setTimeout(() => {
      armed = false;
      control.classList.remove("is-armed");
      label.textContent = defaultLabel;
      hint.textContent = defaultHint;
    }, 4000);
  });
  return { reset() { done = false; held = false; armed = false; label.textContent = defaultLabel; hint.textContent = defaultHint; control.classList.remove("is-done", "is-armed"); }, ring };
}

/* ---------- Particles ---------- */
function burst(originX, originY) {
  const canvas = el("canvas", "seal-particles");
  canvas.setAttribute("aria-hidden", "true");
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = innerWidth * ratio;
  canvas.height = innerHeight * ratio;
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const styles = getComputedStyle(document.documentElement);
  const colors = ["--airmail-red", "--airmail-red", "--airmail-red-ink", "--stamp-gold", "--sheet", "--rule", "--airmail-blue"]
    .map((name) => styles.getPropertyValue(name).trim() || "#CF3340");
  const count = innerWidth < 500 ? 80 : 130;
  const parts = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
    const speed = 260 + Math.random() * 560;
    const wax = i % 3 === 0;
    return {
      x: originX, y: originY,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 120,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 14,
      w: wax ? 3 + Math.random() * 4 : 4 + Math.random() * 6, h: wax ? 0 : 2 + Math.random() * 4,
      color: wax ? colors[Math.floor(Math.random() * 3)] : colors[3 + Math.floor(Math.random() * 4)],
      drag: 0.9 + Math.random() * 0.06,
    };
  });
  const start = performance.now();
  let last = start;
  const LIFE = 1500;
  return new Promise((resolve) => {
    function frame(now) {
      const dt = Math.min(0.034, (now - last) / 1000);
      last = now;
      const age = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, age - LIFE * 0.55) / (LIFE * 0.45));
      for (const p of parts) {
        p.vx *= Math.pow(p.drag, dt * 10);
        p.vy = p.vy * Math.pow(p.drag, dt * 10) + 1500 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
        ctx.fillStyle = p.color;
        if (!p.h) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.w / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.r);
          ctx.scale(1, Math.cos(p.r * 1.7));
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }
      if (age < LIFE) requestAnimationFrame(frame);
      else {
        canvas.remove();
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

/* ---------- Seal pieces fly off with spin and gravity ---------- */
function shatter(seal) {
  const rect = seal.getBoundingClientRect();
  const layer = el("div", "seal-shards");
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);
  const directions = [[-1, -1.1], [1.1, -0.8], [0.2, 0.6]];
  const animations = PIECES.map((clip, index) => {
    const shard = seal.cloneNode(true);
    shard.classList.add("wax-shard");
    shard.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;clip-path:${clip}`;
    layer.append(shard);
    const [dx, dy] = directions[index];
    const vx = dx * (160 + Math.random() * 80);
    const vy = dy * (220 + Math.random() * 80) - 140;
    const spin = (Math.random() > 0.5 ? 1 : -1) * (160 + Math.random() * 200);
    const frames = [];
    for (let step = 0; step <= 10; step += 1) {
      const t = step / 10 * 0.95;
      frames.push({
        transform: `translate(${vx * t}px, ${vy * t + 0.5 * 1500 * t * t}px) rotate(${spin * t}deg) scale(${1 - t * 0.25})`,
        opacity: step < 7 ? 1 : 1 - (step - 6) / 4,
      });
    }
    return shard.animate(frames, { duration: 950, easing: "linear", fill: "forwards" }).finished;
  });
  seal.style.visibility = "hidden";
  return Promise.all(animations).then(() => layer.remove());
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

/* ---------- The sequence ----------
   stage:   the .seal-stage element holding the envelope
   opening: a promise for the opened capsule (the API call, already running)
   reveal:  renders the opened view and returns { letter, items, title, after }
*/
export async function playBreak({ stage, opening, preview, reveal }) {
  const envelope = stage.querySelector(".envelope");
  const seal = envelope.querySelector(".wax-seal");
  const stampSlot = envelope.querySelector(".stamp-slot");
  stage.classList.add("is-breaking");

  if (reducedMotion()) {
    const capsule = await opening;
    const fade = stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
    await fade.finished;
    const view = reveal(capsule);
    view.root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease-out" });
    view.after?.();
    return capsule;
  }

  // Beat 3: the seal cracks, then bursts.
  playCrack();
  seal.classList.add("is-cracking");
  await wait(230);
  const sealRect = seal.getBoundingClientRect();
  shatter(seal);
  burst(sealRect.left + sealRect.width / 2, sealRect.top + sealRect.height / 2);
  stage.classList.add("is-flash");

  // As soon as the content arrives, the letter inside shows its real first lines.
  let opened = null;
  opening.then((capsule) => {
    opened = capsule;
    preview?.(capsule, envelope.querySelector(".env-letter"));
  }).catch(() => {});

  // Beat 4: the flap lifts in 3D, the letter slides up, the stamp is cancelled.
  await wait(120);
  playTear();
  envelope.classList.add("is-opening");
  await wait(520);
  stampSlot?.classList.add("is-cancelling");
  await wait(900);

  try {
    opened = await opening;
  } catch (error) {
    stage.classList.remove("is-breaking", "is-flash");
    envelope.classList.remove("is-opening");
    stampSlot?.classList.remove("is-cancelling");
    seal.style.visibility = "";
    seal.classList.remove("is-cracking");
    throw error;
  }

  // The letter leaves the envelope and settles full size where the opened page puts it.
  const from = envelope.querySelector(".env-letter").getBoundingClientRect();
  const ghost = stage.cloneNode(true);
  ghost.classList.add("seal-ghost");
  const stageRect = stage.getBoundingClientRect();
  ghost.style.cssText = `left:${stageRect.left}px;top:${stageRect.top}px;width:${stageRect.width}px;height:${stageRect.height}px`;
  ghost.querySelector(".env-letter").style.visibility = "hidden";
  // The dark room lifts quickly; the empty envelope sinks away more slowly.
  const backdrop = el("div", "ghost-backdrop");
  ghost.prepend(backdrop);
  document.body.append(ghost);

  const view = reveal(opened);
  await nextFrame();
  const letter = view.letter;
  const to = letter.getBoundingClientRect();
  const scale = from.width / to.width;
  const visible = Math.min(to.height, from.height / scale);
  letter.style.transformOrigin = "top left";
  letter.style.position = "relative";
  letter.style.zIndex = "66";
  const settle = letter.animate([
    { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${scale})`, clipPath: `inset(0 0 ${to.height - visible}px 0)`, boxShadow: "0 30px 60px -20px rgba(0,0,0,.6)" },
    { transform: "none", clipPath: "inset(0 0 0 0)" },
  ], { duration: 900, easing: "cubic-bezier(.45, 0, .15, 1)" });
  backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-out", fill: "forwards" });
  const sink = ghost.querySelector(".stage-envelope");
  sink.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(60px) scale(.94)" }],
    { duration: 560, easing: "cubic-bezier(.5, 0, .7, .4)", fill: "forwards" }).finished.then(() => ghost.remove());
  view.title?.animate([{ opacity: 0, transform: "translateY(12px)", clipPath: "inset(0 100% 0 0)" }, { opacity: 1, transform: "none", clipPath: "inset(0 0 0 0)" }],
    { duration: 700, delay: 420, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "backwards" });
  view.items.forEach((item, index) => item.animate([{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }],
    { duration: 480, delay: 760 + index * 110, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "backwards" }));
  await settle.finished;
  letter.style.transformOrigin = letter.style.position = letter.style.zIndex = "";
  view.after?.();
  return opened;
}
