const picker = document.querySelector(".role-picker");
const field = picker.querySelector("#role-input");
const toggle = picker.querySelector("#role-toggle");
const list = picker.querySelector("#role-options");
const options = Array.from(list.children);
let active = null;

const searchKey = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
const visibleOptions = () => options.filter(option => !option.hidden);

function highlight(option) {
  if (active) active.setAttribute("aria-selected", "false");
  active = option ?? null;
  if (active) {
    active.setAttribute("aria-selected", "true");
    field.setAttribute("aria-activedescendant", active.id);
  } else field.removeAttribute("aria-activedescendant");
}

function updateList(filter = "") {
  const value = searchKey(filter.trim());
  for (const option of options) option.hidden = !searchKey(option.textContent).includes(value);
  list.hidden = !visibleOptions().length;
  field.setAttribute("aria-expanded", String(!list.hidden));
  highlight(null);
}

function closeList() {
  list.hidden = true;
  field.setAttribute("aria-expanded", "false");
  highlight(null);
}
function select(option) {
  field.value = option.textContent;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  closeList();
}

field.addEventListener("input", () => updateList(field.value));
field.addEventListener("click", () => { if (list.hidden) updateList(); });
field.addEventListener("keydown", event => {
  if (event.key === "Escape" && !list.hidden) {
    event.stopPropagation();
    closeList();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (list.hidden) updateList();
    const choices = visibleOptions();
    const current = choices.indexOf(active);
    const next = event.key === "ArrowDown" ? current + 1 : current < 0 ? choices.length - 1 : current - 1;
    highlight(choices[(next + choices.length) % choices.length]);
    active?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter" && active) {
    event.preventDefault();
    select(active);
  } else if (event.key === "Tab") closeList();
});
toggle.addEventListener("pointerdown", event => event.preventDefault());
toggle.addEventListener("click", () => {
  field.focus();
  if (list.hidden) updateList();
  else closeList();
});
list.addEventListener("pointerdown", event => event.preventDefault());
list.addEventListener("click", event => {
  const option = event.target.closest("[role=option]");
  if (option) select(option);
});
field.addEventListener("blur", closeList);
document.addEventListener("pointerdown", event => {
  if (!picker.contains(event.target)) closeList();
});
