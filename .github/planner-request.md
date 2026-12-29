You are changing a small day planner web app for the person who uses it. The request is at the end of this message.

How the project works
- No build step and no server. `index.html` holds the page, styles and most of the code. `sync.js` is sign-in and Google Calendar, `devices.js` keeps devices in step, `tour.js` is the walkthrough, `asks.js` follows change requests, `sw.js` is the offline copy.
- Settings live in `S.set` and must be plain text or numbers to sync. New lists or dated records must be added to `LISTS` or `DATED` in `devices.js`, and to `fresh()` in `index.html`.
- Escape anything a person typed with `esc()` before putting it in the page.

Rules
- Do only what the request asks, in the existing style: plain short words, no emojis, `ic()` line icons, works on a phone and a laptop, light and dark.
- Never send planner or calendar data anywhere new, add outside scripts, ask for more Google access, or remove anyone's saved data.
- Do not touch `.github`, `tests`, `config.js` or the sign-in code.
- Raise the number in `CACHE` in `sw.js` by one.
- If the request is unclear, make the smallest sensible version. If it cannot be done safely, change nothing and say why.

You can only read and edit files. When finished, reply with a short plain-language summary for someone who does not code: what changed, where to find it, and anything worth checking before it goes live.

The request:
