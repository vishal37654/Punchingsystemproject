# Customer logo

Drop the logo file here as **`logo.svg`** (preferred) or **`logo.png`**, and the
app picks it up with no code change: the sidebar and the sign-in screen render
`/brand/logo.svg` and fall back to `/brand/logo.png`, then to a plain wordmark
if neither file is present.

Guidance for the file itself:

- An SVG stays sharp on every screen and in the PWA install prompt.
- A PNG should be at least 320 px wide with a transparent background.
- Keep the artwork as the owner supplies it. Do not recolour it, stretch it,
  or trace an approximation from a screenshot - a redrawn mark is both wrong
  and, for a registered mark, not yours to redraw.

The mark belongs to whoever owns it. Use it here only with that owner's
permission - normal for a system built for them, not something to assume.

Nothing in this folder is committed except this file; see .gitignore.

## Sign-in photograph (optional)

Drop a wide photograph here as **`login.jpg`** and it appears behind the blue
panel on the sign-in screen, under a gradient. With no file the panel is the
gradient alone - a finished design, not a gap. Use a photograph the owner has
supplied or licensed; never one lifted from a web page.
