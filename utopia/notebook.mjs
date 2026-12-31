import { MAX_NOTE_ITEMS, MAX_NOTE_TEXT, MAX_NOTE_TITLE, uid } from "/harley-aguilar.github.io/utopia/character.mjs?v=anotacoes";

const ALL_FOLDERS = "*";

export function connectNotebook(panel, { character, editable, save, confirmDelete }) {
  const $ = (selector) => panel.querySelector(selector);
  const folderPicker = $("#notes-folder");
  const notePicker = $("#notes-list");
  const text = $("#notes-text");
  const empty = $("#notes-empty");
  const addNote = $("#note-add");
  const addFolder = $("#notes-folder-add");
  const folderMenu = $("#notes-folder-menu");
  const noteMenu = $("#note-menu");
  const editor = document.querySelector("#editor");
  const editorForm = document.querySelector("#editor-form");

  let owner;
  let scope = ALL_FOLDERS;
  let noteId = "";
  text.maxLength = MAX_NOTE_TEXT;

  function closeMenus() {
    folderMenu.open = noteMenu.open = false;
  }

  function render() {
    const current = character();
    if (!current) return;
    if (owner !== current) {
      owner = current;
      scope = ALL_FOLDERS;
      noteId = "";
      closeMenus();
    }
    const { folders, notes } = current.notebook;
    const names = new Map(folders.map(folder => [folder.id, folder.name]));
    if (scope && scope !== ALL_FOLDERS && !names.has(scope)) scope = ALL_FOLDERS;
    const visible = scope === ALL_FOLDERS ? notes : notes.filter(note => note.folderId === scope);
    const note = visible.find(entry => entry.id === noteId) ?? visible[0];
    noteId = note?.id ?? "";
    folderPicker.replaceChildren(
      new Option("Todas as anotações", ALL_FOLDERS), new Option("Sem pasta", ""),
      ...folders.map(folder => new Option(folder.name, folder.id)),
    );
    folderPicker.value = scope;
    notePicker.replaceChildren(...visible.map(entry => new Option(
      scope === ALL_FOLDERS && entry.folderId ? entry.title + " · " + names.get(entry.folderId) : entry.title, entry.id,
    )));
    if (!note) notePicker.add(new Option("Nenhuma anotação", ""));
    notePicker.value = noteId;
    notePicker.disabled = !note;
    if (text.value !== (note?.text ?? "")) text.value = note?.text ?? "";

    const canEdit = editable();
    text.hidden = !note;
    text.readOnly = !canEdit;
    empty.hidden = Boolean(note);
    empty.textContent = canEdit ? "Crie uma anotação para começar." : "Nenhuma anotação nesta pasta.";
    addNote.hidden = addFolder.hidden = !canEdit;
    addNote.disabled = notes.length >= MAX_NOTE_ITEMS;
    addFolder.disabled = folders.length >= MAX_NOTE_ITEMS;
    folderMenu.hidden = !canEdit || !names.has(scope);
    noteMenu.hidden = !canEdit || !note;
  }

  function selectedNote() {
    return character()?.notebook.notes.find(note => note.id === noteId);
  }

  function showEditor({ title, label, value = "", folders, folderId, apply, focus }) {
    closeMenus();
    document.querySelector("#dialog-title").textContent = title;
    const input = document.createElement("input");
    const name = document.createElement("label");
    input.value = value;
    input.autofocus = true;
    input.required = true;
    input.maxLength = MAX_NOTE_TITLE;
    name.append(label, input);
    editorForm.replaceChildren(name);

    let destination;
    if (folders) {
      const field = document.createElement("label");
      destination = document.createElement("select");
      destination.setAttribute("aria-label", "Pasta");
      destination.append(new Option("Sem pasta", ""), ...folders.map(folder => new Option(folder.name, folder.id)));
      destination.value = folderId;
      field.append("Pasta", destination);
      editorForm.append(field);
    }
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.dataset.close = "";
    cancel.textContent = "Cancelar";
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "primary";
    submit.textContent = "Salvar";
    actions.append(cancel, submit);
    editorForm.append(actions);
    input.addEventListener("input", () => input.setCustomValidity(""));
    editorForm.onsubmit = (event) => {
      event.preventDefault();
      if (!editable()) return;
      const title = input.value.trim();
      if (!title) {
        input.setCustomValidity("Informe um nome.");
        input.reportValidity();
        return;
      }
      apply(title, destination?.value);
      save();
      render();
      editor.close();
      focus.focus();
    };
    editor.showModal();
    input.select();
  }

  function editNote(note) {
    const { notes, folders } = character().notebook;
    showEditor({
      title: note ? "Editar anotação" : "Nova anotação",
      label: "Nome da anotação",
      value: note?.title,
      folders,
      folderId: note?.folderId ?? (scope === ALL_FOLDERS ? "" : scope),
      apply(title, folderId) {
        if (note) Object.assign(note, { title, folderId });
        else {
          note = { id: uid(), title, folderId, text: "" };
          notes.push(note);
        }
        if (scope !== ALL_FOLDERS) scope = folderId;
        noteId = note.id;
      },
      focus: note ? notePicker : text,
    });
  }

  function editFolder(folder) {
    const { folders } = character().notebook;
    showEditor({
      title: folder ? "Renomear pasta" : "Nova pasta",
      label: "Nome da pasta",
      value: folder?.name,
      apply(name) {
        if (folder) folder.name = name;
        else {
          scope = uid();
          folders.push({ id: scope, name });
        }
      },
      focus: folderPicker,
    });
  }

  folderPicker.addEventListener("change", () => { scope = folderPicker.value; closeMenus(); render(); });
  notePicker.addEventListener("change", () => { noteId = notePicker.value; closeMenus(); render(); });
  text.addEventListener("input", () => {
    const note = selectedNote();
    if (!note || !editable()) return;
    note.text = text.value;
    save();
  });
  addNote.addEventListener("click", () => { if (editable()) editNote(); });
  addFolder.addEventListener("click", () => { if (editable()) editFolder(); });
  $("#note-edit").addEventListener("click", () => {
    const note = selectedNote();
    if (editable() && note) editNote(note);
  });
  $("#notes-folder-edit").addEventListener("click", () => {
    const folder = character()?.notebook.folders.find(item => item.id === scope);
    if (editable() && folder) editFolder(folder);
  });
  $("#note-delete").addEventListener("click", () => {
    const note = selectedNote();
    if (!editable() || !note) return;
    closeMenus();
    const book = character().notebook;
    confirmDelete("Excluir anotação?", "A anotação “" + note.title + "” será removida.", () => {
      book.notes = book.notes.filter(entry => entry.id !== note.id);
    });
  });
  $("#notes-folder-delete").addEventListener("click", () => {
    const book = character()?.notebook;
    const folder = book?.folders.find(item => item.id === scope);
    if (!editable() || !folder) return;
    closeMenus();
    confirmDelete("Excluir pasta?", "As anotações de “" + folder.name + "” serão movidas para Sem pasta.", () => {
      book.folders = book.folders.filter(item => item.id !== folder.id);
      for (const note of book.notes) if (note.folderId === folder.id) note.folderId = "";
      scope = "";
    });
  });
  document.addEventListener("pointerdown", (event) => {
    for (const menu of [folderMenu, noteMenu]) if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const menu = panel.querySelector(".notes-menu[open]");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  });
  return render;
}
