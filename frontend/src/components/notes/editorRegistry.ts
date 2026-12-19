// Lightweight registry for the active CodeMirror editor view, selection, and
// cursor insertion helpers without pulling CodeMirror or KaTeX into the entry bundle.

import type { EditorView } from "@codemirror/view";

/** The editor on screen, for tools that act on the selection or cursor
 * (the assistant inserting an answer, study actions on the selected text). */
export const activeEditor: { view: EditorView | null } = { view: null };

export function editorSelection(): string {
  const v = activeEditor.view;
  if (v) {
    const { from, to } = v.state.selection.main;
    if (to > from) return v.state.sliceDoc(from, to);
  }
  return window.getSelection()?.toString() ?? "";
}

/** Insert text at the cursor of the editor; false when no editor is open. */
export function insertAtCursor(text: string): boolean {
  const v = activeEditor.view;
  if (!v) return false;
  const { from, to } = v.state.selection.main;
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
  v.focus();
  return true;
}
