import { errorText, sendJson, setToken, token } from "./api.js";
import "./nav.js";

const form = document.querySelector("#auth-form");
const next = new URLSearchParams(location.search).get("next");
const allowed = /\/(?:home|create|capsule|feed|friends|profile|dashboard)\.html$/;

function destination() {
  if (!next) return "home.html";
  try {
    const url = new URL(next, location.href);
    const directory = new URL(".", location.href).pathname;
    if (url.origin === location.origin && allowed.test(url.pathname)
        && url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1) === directory) return url.href;
  } catch {
    // Fall back to the dashboard for malformed links.
  }
  return "home.html";
}

if (token()) location.replace(destination());
document.querySelector("[data-auth-link]").search = next ? new URLSearchParams({ next }) : "";
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = form.querySelector("button");
  const feedback = form.querySelector("[data-feedback]");
  const values = Object.fromEntries(new FormData(form));
  const registering = form.hasAttribute("data-register");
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
      const result = await sendJson("/auth/login", "POST", {
        login: (registering ? values.username : values.login).trim(),
        password: values.password,
      }, auth);
      setToken(result.accessToken);
      location.replace(destination());
    } catch (error) {
      if (!registering) throw error;
      feedback.textContent = "Account created. Use the Log in link to continue. " + errorText(error);
      return;
    }
  } catch (error) {
    feedback.textContent = errorText(error);
  } finally {
    submit.disabled = false;
  }
});
