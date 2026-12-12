# Golfgag action buttons

All native app buttons use `data-golf-button`. Keep native buttons and links, with the existing event handler, type, disabled state and accessible name. The shared styles in `golfgag/src/app/globals.css` own the palette, corner radius, focus, hover and disabled appearance. Utilities can still set spacing or layout.

- `primary`: the main action (save, start, submit).
- `secondary`: cancel, back, refresh with a button surface, or a less prominent action.
- `danger` / `danger-soft`: final confirmation of a destructive action / entry point to it.
- `text` / `text-danger`: smaller inline actions that should still read like links.
- `choice`: full-size toggles and selections. Supply `aria-pressed` or `aria-expanded` to show the active state.
- `compact-choice`, `icon`, `icon-danger`, `keypad`, `score-cell`, `option`, `card`, `card-content` and `inverse`: specialized controls on scorecards, lists, menus and dark surfaces. These preserve their space constraints or local color semantics.

A button that triggers navigation can retain its existing semantic link when it only navigates. Ordinary text links are separate from button surfaces. Do not use a destructive color just to make a regular save stand out.
