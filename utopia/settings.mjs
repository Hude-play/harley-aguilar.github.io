import {setupProfile} from "./gateway.mjs";
const settings = document.querySelector("#site-settings");
setupProfile();
document.addEventListener("pointerdown", event => {
  if (settings.open && !settings.contains(event.target)) settings.open = false;
});
function closeSettings() {
  settings.open = false;
  settings.querySelector("summary").focus();
}
document.querySelector("#close-settings").addEventListener("click", closeSettings);
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !settings.open || document.querySelector("dialog[open]")) return;
  closeSettings();
});
