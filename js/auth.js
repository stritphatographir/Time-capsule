import { authConfig, errorText, safeNext, sendJson, setToken, token } from "./api.js";
import { el, stamp } from "./ui.js";
import "./nav.js";

const form = document.querySelector("#auth-form");
// Only a same-origin page of this app is a valid place to return to.
const next = safeNext(new URLSearchParams(location.search).get("next"));
const registering = form.hasAttribute("data-register");

function destination() {
  return next || "home.html";
}

// Already signed in with a live token: skip the form.
if (token()) location.replace(destination());

function signedIn(result) {
  setToken(result.accessToken);
  location.replace(destination());
}

/* Google sign-in: shown only when the server has a client id. */
async function googleSignIn() {
  const slot = document.querySelector("#google-signin");
  const target = document.querySelector("#google-button");
  const feedback = form.querySelector("[data-feedback]");
  const config = await authConfig();
  if (!config?.googleClientId) return;
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.addEventListener("load", () => {
    const google = window.google?.accounts?.id;
    if (!google) return;
    google.initialize({
      client_id: config.googleClientId,
      callback: async ({ credential }) => {
        feedback.textContent = "";
        try {
          signedIn(await sendJson("/auth/google", "POST", { credential }, { auth: false }));
        } catch (error) {
          feedback.textContent = `Google sign-in didn’t work. ${errorText(error)} Try again or use your email.`;
        }
      },
    });
    google.renderButton(target, {
      type: "standard",
      theme: document.documentElement.dataset.theme === "dark" ? "filled_black" : "outline",
      size: "large",
      shape: "pill",
      text: registering ? "signup_with" : "signin_with",
      locale: document.documentElement.lang || "en",
      width: Math.min(target.clientWidth || 360, 400),
    });
    slot.hidden = false;
  }, { once: true });
  document.head.append(script);
}

/* Decorative stamps beside the form: the three states of a capsule. */
function stampArt() {
  const art = document.querySelector("#auth-art");
  if (!art) return;
  const year = new Date().getFullYear();
  const samples = [
    { title: "Me at 30", status: "sealed", openAt: new Date(year + 5, 5, 14).toISOString() },
    { title: "New Year letter", status: "ready", openAt: new Date(year, 0, 1).toISOString() },
    { title: "First week of uni", status: "opened", openAt: new Date(year - 1, 8, 30).toISOString(), openedAt: new Date(year - 1, 8, 30).toISOString() },
  ];
  art.append(...samples.map((sample) => stamp(sample, { href: null, from: null })));
  art.append(el("p", "auth-art-caption", "Sealed, ready, opened."));
}

document.querySelector("[data-auth-link]").search = next ? new URLSearchParams({ next }) : "";
stampArt();
googleSignIn();

/* Server-side field errors sit under their own field and are announced. */
function showFieldErrors(fields = []) {
  form.querySelectorAll(".field-error[data-for]").forEach((node) => node.remove());
  form.querySelectorAll("[aria-invalid]").forEach((input) => input.removeAttribute("aria-invalid"));
  let first = null;
  for (const { field, message } of fields) {
    const input = form.elements[String(field).replace(/^body\./, "")];
    if (!input?.closest) continue;
    const error = el("p", "field-error", message);
    error.dataset.for = input.name;
    error.id = `${input.name}-error`;
    error.setAttribute("role", "alert");
    input.closest("label").after(error);
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-errormessage", error.id);
    first ??= input;
  }
  first?.focus();
  return Boolean(first);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector("[data-feedback]");
  showFieldErrors();
  const values = Object.fromEntries(new FormData(form));
  const auth = { auth: false };
  submit.disabled = true;
  feedback.textContent = "";
  try {
    if (registering) {
      values.displayName = values.displayName.trim();
      if (!values.displayName) delete values.displayName;
      await sendJson("/auth/register", "POST", values, auth);
    }
    try {
      signedIn(await sendJson("/auth/login", "POST", {
        login: (registering ? values.username : values.login).trim(),
        password: values.password,
      }, auth));
    } catch (error) {
      if (!registering) throw error;
      feedback.textContent = "Account created. Use the Log in link to continue. " + errorText(error);
      return;
    }
  } catch (error) {
    feedback.textContent = showFieldErrors(error.fields) ? error.message : errorText(error);
  } finally {
    submit.disabled = false;
  }
});
