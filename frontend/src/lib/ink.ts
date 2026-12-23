// Colors chosen as data (a category, a priority, a goal) or fixed in the code are picked for the dark theme. As text on
// the light theme they are too pale, so there their lightness is capped; the hue stays. In the dark theme nothing changes.
// The caps are --nv-ink and --nv-fill in styles.css, and a surface with data-theme="dark" gets the dark values back.

/** A color to write with, or to draw a small icon with. */
export const ink = (colour: string | undefined): string | undefined => (colour ? `oklch(from ${colour} min(l, var(--nv-ink)) c h)` : undefined);

/** A color to paint behind white text. */
export const fill = (colour: string | undefined): string | undefined => (colour ? `oklch(from ${colour} min(l, var(--nv-fill)) c h)` : undefined);
