// The capsule's song: a card on the opened page, and one shared player that the press on
// "Tear it off" unlocks, so the browser lets it start with sound once the letter is out.
import { searchSongsOnServer, songStoreUrl } from "./api.js";
import { button, el, icon } from "./ui.js";

// 10 ms of silence. Safari and phones only let a player make sound later if it first played
// inside a gesture, and the real link is unknown until the capsule opens.
const SILENCE = "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
const player = el("audio");
player.preload = "auto";
player.controls = true;
let unlocked = false;

// Songs saved without a preview link (older capsules, demo data) get one from the iTunes search.
function resolvePreview(song) {
  if (song.previewUrl) return Promise.resolve(song.previewUrl);
  song.lookup ??= searchSongsOnServer(`${song.title} ${song.artist}`)
    .then((results) => results.find((result) => result.previewUrl)?.previewUrl || null)
    .catch(() => null);
  return song.lookup;
}

/** Call from a press: pointerdown, pointerup and keydown all work, the first that counts as a gesture wins. */
export function unlockSong() {
  if (unlocked || !player.paused) return;
  unlocked = true;
  if (player.src) player.muted = true; // a replay: the player already holds the real song
  else player.src = SILENCE;
  player.play().then(() => {
    player.pause();
    player.currentTime = 0;
  }, () => {
    unlocked = false;
  }).finally(() => {
    player.muted = false;
  });
}

async function cue(song) {
  const url = await resolvePreview(song);
  if (url && player.src !== url) player.src = url;
  return url;
}

export async function playSong(song) {
  if (await cue(song)) await player.play().catch(() => {});
}

/** The song card. With `offer`, a button starts the song for readers whose browser blocked it. */
export function songCard(song, { offer = false } = {}) {
  const box = el("div", "song-card");
  if (song.artwork) {
    const art = el("img");
    art.src = song.artwork;
    art.alt = "";
    art.width = 72;
    art.height = 72;
    box.append(art);
  } else {
    const art = el("span", "song-art-fallback");
    art.append(icon("song"));
    box.append(art);
  }

  const info = el("div", "selected-info");
  player.hidden = true;
  info.append(el("p", "song-name", song.title), el("p", "song-artist", song.artist), player);
  box.append(info);

  const storeUrl = songStoreUrl(song);
  if (storeUrl) {
    const credit = el("p", "field-hint", "Preview courtesy of iTunes. ");
    const store = el("a", "", "Open in Apple Music");
    store.href = storeUrl;
    store.target = "_blank";
    store.rel = "noopener";
    credit.append(store);
    info.append(credit);
  }

  cue(song).then((url) => {
    if (!url) return;
    player.hidden = false;
    if (!offer || !player.paused) return;
    const play = button("Play the song", () => playSong(song), "button button-primary play-offer");
    player.addEventListener("play", () => play.remove(), { once: true });
    box.append(play);
  });
  return box;
}
