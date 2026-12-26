// The overlay's look. It lives in a shadow root, so the page's styles do not reach it.

export const CSS_TEXT = `
:host { all: initial; }
.layer {
  --bg: #ffffff; --fg: #111827; --muted: #4b5563; --line: #d1d5db; --soft: #f3f4f6;
  --accent: #4f46e5; --accent-fg: #ffffff; --warn: #b45309; --bad: #b91c1c; --good: #15803d;
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: var(--fg);
  position: fixed; inset: 0; pointer-events: none;
  text-align: left; letter-spacing: normal; text-transform: none; white-space: normal;
}
@media (prefers-color-scheme: dark) {
  .layer {
    --bg: #1f2430; --fg: #f3f4f6; --muted: #c3c9d4; --line: #3f4657; --soft: #2a3040;
    --accent: #a5b4fc; --accent-fg: #111827; --warn: #fbbf24; --bad: #fca5a5; --good: #86efac;
  }
}
* { box-sizing: border-box; }
button, textarea, input { font: inherit; color: inherit; }
button {
  min-height: 32px; min-width: 32px; padding: 4px 10px; cursor: pointer;
  background: var(--soft); border: 1px solid var(--line); border-radius: 8px;
}
button:hover { border-color: var(--accent); }
button:focus-visible, textarea:focus-visible, input:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 2px;
}
button.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
button[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
.cover { position: fixed; pointer-events: auto; background: transparent; border: 1px dashed var(--accent); border-radius: 3px; padding: 0; }
.cover:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }
.outline { position: fixed; border: 2px solid var(--accent); border-radius: 3px; pointer-events: none; }
.outline.selected { border-style: dashed; }
.outline.area { border-style: dashed; background: color-mix(in srgb, var(--accent) 12%, transparent); }
.tag {
  position: fixed; max-width: 320px; padding: 2px 6px; border-radius: 4px; pointer-events: none;
  background: var(--accent); color: var(--accent-fg); font-size: 12px;
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.panel {
  pointer-events: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 12px;
  box-shadow: 0 8px 28px rgb(0 0 0 / 0.25);
}
.toolbar {
  position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%);
  display: flex; gap: 6px; padding: 6px; align-items: center; white-space: nowrap;
  /* Without its own width, a box starting at 50% gets only the other half of the window. */
  width: max-content; max-width: calc(100vw - 16px); flex-wrap: wrap; justify-content: center;
}
@media (max-width: 559px) { .toolbar .hint { display: none; } }
@media (max-width: 419px) { .toolbar .keys .more { display: none; } }
.toolbar .hint { color: var(--muted); font-size: 12px; padding: 0 6px; }
.toolbar .keys { font-size: 13px; padding: 0 8px; }
.box.adding { top: 8px; right: 8px; width: 260px; }
.grip { cursor: move; touch-action: none; }
/* On a narrow window the box would cover what is being tried, so it stays in the lower part. */
@media (max-width: 700px) { .box.trying { max-height: 55vh; } }
.box { position: fixed; width: 320px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow: auto; padding: 12px; }
.box header { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.box header strong { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.row.end { justify-content: flex-end; }
textarea {
  width: 100%; min-height: 80px; resize: vertical; padding: 8px;
  background: var(--bg); border: 1px solid var(--line); border-radius: 8px;
}
.try { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 8px; margin: 0 0 8px; padding: 8px; border: 1px solid var(--line); border-radius: 8px; min-width: 0; }
.try label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; min-width: 0; }
.try .wide { grid-column: 1 / -1; }
.try input { min-height: 28px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
.try input[type="number"] { width: 64px; padding: 2px 4px; }
.try input[type="text"] { flex: 1; min-width: 0; padding: 2px 6px; }
.try input[type="color"] { width: 44px; padding: 1px; }
.try .row, .try p { margin: 0; }
button:disabled { opacity: 0.55; cursor: default; }
.change { margin: 0 0 8px; padding: 8px; background: var(--soft); border-radius: 8px; overflow-wrap: anywhere; }
.errors { margin: 8px 0 0; padding: 0; list-style: none; }
.errors li { display: flex; gap: 6px; align-items: center; font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
.errors li span { flex: 1; }
.note { margin: 8px 0 0; font-size: 12px; color: var(--muted); }
.note.warn { color: var(--warn); }
.pin {
  position: fixed; pointer-events: auto; min-width: 26px; height: 26px; min-height: 26px; padding: 0 6px;
  border-radius: 13px; border: 2px solid #ffffff; background: #4f46e5; color: #ffffff;
  font-size: 12px; font-weight: 700; box-shadow: 0 2px 6px rgb(0 0 0 / 0.35);
}
.pin.sent { border-radius: 6px; background: #1d4ed8; }
.pin.done, .pin.answered { border-radius: 2px; background: #15803d; }
.pin.done::after, .pin.answered::after { content: " ✓"; }
.pin.needs_answer, .pin.not_done, .pin.missed { border-radius: 2px; background: #b45309; }
.pin.needs_answer::after, .pin.not_done::after, .pin.missed::after { content: " !"; }
.pin.accepted { background: #6b7280; }
.pin.accepted::after { content: " ✓"; }
.pin.reopened { background: #b91c1c; }
.pin.reopened::after { content: " ↻"; }
.pin.maybe { border: 2px dashed #111827; background: #fde68a; color: #111827; }
.popover { position: fixed; width: 280px; padding: 10px; overflow-wrap: anywhere; }
.popover ul { margin: 0; padding: 0; list-style: none; }
.editor {
  position: fixed; pointer-events: auto; border: 2px solid var(--accent); border-radius: 4px;
  padding: 0; margin: 0; resize: both; overflow: auto; min-height: 0;
}
.toast { position: fixed; left: 50%; bottom: 72px; transform: translateX(-50%); padding: 8px 14px; width: max-content; max-width: 90vw; }
.flash { position: fixed; border: 4px solid #e11d48; border-radius: 6px; pointer-events: none; animation: flash 0.5s 3 alternate; }
@keyframes flash { from { opacity: 1; } to { opacity: 0.2; } }
@media (prefers-reduced-motion: reduce) { .flash { animation: none; } }
`;
