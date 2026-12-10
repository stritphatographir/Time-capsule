import { button, el, icon } from "./ui.js";

const MAX_MEDIA_BYTES = 10 * 1024 ** 2;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const formats = [["audio/webm", "webm"], ["audio/ogg", "ogg"], ["audio/mp4", "m4a"]];

export const ACCEPTED_TYPES = [...PHOTO_TYPES, ...formats.map(([type]) => type), "audio/mpeg"];

/* A styled file picker: the real input stays focusable but invisible inside a button-like label. */
export function filePicker(id, text, { accept = PHOTO_TYPES.join(","), multiple = true } = {}) {
  const label = el("label", "file-pick button button-secondary");
  label.htmlFor = id;
  const input = el("input", "file-input");
  input.type = "file";
  input.id = id;
  input.accept = accept;
  input.multiple = multiple;
  label.append(icon("photo"), el("span", "", text), input);
  return { label, input };
}
// Elements default to the composer's; the sealed capsule page passes its own.
export function attachmentPicker({
  photos = document.querySelector("#photos"),
  record = document.querySelector("#record"),
  status = document.querySelector("#media-status"),
  list = document.querySelector("#attachments"),
  limit = 10,
  extraTypes = [],
} = {}) {
  const files = [];
  let recorder;
  let pending = false;
  let stopStream;

  function draw() {
    list.replaceChildren(...files.map((entry) => {
      const row = el("li");
      const preview = el(entry.file.type.startsWith("audio/") ? "audio" : "img");
      preview.src = entry.url;
      if (preview.tagName === "AUDIO") {
        preview.controls = true;
        preview.setAttribute("aria-label", "Voice memo preview");
      } else preview.alt = `Preview of ${entry.file.name}`;
      const remove = button("Remove", () => {
        files.splice(files.indexOf(entry), 1);
        URL.revokeObjectURL(entry.url);
        draw();
        photos.focus();
      }, "text-button");
      remove.setAttribute("aria-label", `Remove ${entry.file.name}`);
      row.append(preview, el("span", "", entry.file.name), remove);
      return row;
    }));
  }

  function add(file) {
    if (!PHOTO_TYPES.includes(file.type) && !formats.some(([type]) => type === file.type) && !extraTypes.includes(file.type)) {
      return `${file.name} uses an unsupported file type.`;
    }
    if (file.size > MAX_MEDIA_BYTES) return `${file.name} exceeds 10 MB.`;
    if (files.length >= limit) return limit === 10 ? "A capsule can hold up to 10 attachments." : `There’s room for ${limit} more attachment${limit === 1 ? "" : "s"}.`;
    files.push({ file, url: URL.createObjectURL(file) });
    return "";
  }

  photos.addEventListener("change", () => {
    status.textContent = [...photos.files].map(add).filter(Boolean).join(" ");
    photos.value = "";
    draw();
  });

  const format = globalThis.MediaRecorder && formats.find(([type]) => MediaRecorder.isTypeSupported(type));
  if (!navigator.mediaDevices?.getUserMedia || !format) {
    record.disabled = true;
    status.textContent = "Voice recording is unavailable in this browser.";
  } else record.addEventListener("click", async () => {
    if (recorder?.state === "recording") {
      recorder.stop();
      record.disabled = true;
      return;
    }
    if (pending) return;
    pending = true;
    record.disabled = true;
    try {
      const [type, extension] = format;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stopStream = () => stream.getTracks().forEach((track) => track.stop());
      recorder = new MediaRecorder(stream, { mimeType: type });
      const chunks = [];
      let size = 0;
      let failed = false;
      recorder.addEventListener("dataavailable", ({ data }) => {
        size += data.size;
        if (size > MAX_MEDIA_BYTES) {
          if (recorder.state === "recording") recorder.stop();
          record.disabled = true;
        } else chunks.push(data);
      });
      recorder.addEventListener("error", () => {
        failed = true;
        stopStream();
        reset("The recording stopped because of a browser error.");
      });
      recorder.addEventListener("stop", () => {
        stopStream();
        if (failed) return;
        const message = size > MAX_MEDIA_BYTES ? "The voice memo exceeded 10 MB. Try a shorter recording."
          : !size ? "No audio was recorded. Try again."
          : add(new File(chunks, `voice-memo.${extension}`, { type }));
        draw();
        reset(message || "Voice memo added.");
      });
      recorder.start(1000);
      record.textContent = "Stop recording";
      record.disabled = false;
      status.textContent = "Recording…";
    } catch {
      stopStream?.();
      reset("Couldn’t start recording. Check your microphone permissions.");
    }
  });

  function reset(message) {
    pending = false;
    record.disabled = false;
    record.textContent = "Record voice memo";
    status.textContent = message;
  }

  window.addEventListener("pagehide", () => stopStream?.());
  /** Drop the first `count` files: the ones that are uploaded. */
  function dropFirst(count) {
    for (const entry of files.splice(0, count)) URL.revokeObjectURL(entry.url);
    draw();
  }
  return { files, busy: () => pending || recorder?.state === "recording", dropFirst, setLimit(value) { limit = value; } };
}
