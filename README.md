# Late start planner

A day planner that rebuilds itself when you oversleep or run low on energy. It is an installable web app with no build step and no server.

- **I overslept** keeps fixed plans and moves the rest to free gaps, or to tomorrow.
- **Unfinished plans** without a fixed time move to the next day by themselves, once the planner has synced.
- **The day** is a list in order, or a sky timeline you can drag. Plans can be partly done, hold notes, and wait for another task.
- **Colour schemes**, 12 or 24 hour time, and a wake-up goal that can be changed for a single day.
- **Energy slider** lightens today and spreads the rest over the next three days.
- **Accounts** are Google accounts. Signing in with Google is the only way in, every account has its own planner, and any device signed in to it shows the same one.
- Fixed plans sync with Google Calendar both ways.
- **Clear your head** turns a pasted list into plans, repeats, habits and to-dos.
- **Week** shows seven days to drag plans around in.
- **Year** has your word, a life wheel, goals and a square for every day.
- **Sunday review** walks through the week in five steps.
- **Rest passes** protect a habit streak: seven days in a row earn one, and it covers a missed day.
- Goals can fill themselves from a habit, and late to-dos move to today in one tap.
- **Classes** lists lessons from Google Calendar, each with its own notes, by week or by class.
- **Arrange the dashboard**: move, resize and hide widgets.
- **Ask Claude** copies the week for Claude to plan around, and adds the plan it writes.
- **Music** keeps a Spotify playlist at the foot of the menu, playing across pages.
- Also: repeating plans, top three, streaks, reading, notes, calendar, habits, goals, money, self care, memories, focus timer, water, mood and sleep.

Everything is saved on the device, separately for each account, and a copy is kept in a private app folder in the person's own Google Drive, which their other devices read. There is no other server.

## Run it

Service workers and Google sign-in need a web address, not a file:

    python3 -m http.server 8000

Then open http://localhost:8000.

## Put it online

In the repo on GitHub: Settings, Pages, Deploy from a branch, `main`, `/ (root)`, Save.

## Turn on Google sign-in

The owner does this once. After that, anyone using the planner just taps **Sign in with Google**.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable both the **Google Calendar API** and the **Google Drive API**.
2. Under **Google Auth Platform**, set up the app as **External**. Under **Audience**, choose **Publish app**. If you leave it in testing, only listed test users can connect and Google makes them sign in again every seven days.
3. Under **Clients**, create an OAuth client of type **Web application**. Add the planner's full address, with the slash at the end, as an **Authorised redirect URI**. Add `http://localhost:8000/` too if you run it locally.
4. Put the client ID in `config.js`. It is public by design. Do not add the client secret; it isn't used.

Until Google verifies the app, people see a "Google hasn't verified this app" screen the first time (Advanced, then Go to the app), and up to 100 people can connect. That is fine for personal use.

### How sync behaves

- Google events are read-only here. Change them in Google Calendar.
- The main calendar always shows. Any others can be ticked in Settings, and are only ever read.
- Only fixed plans go to Google, always to the main calendar. Flexible plans and the sample day stay in the planner.
- It only changes or deletes events that it created.
- If a plan changed in both places, the planner's version wins.
- Between devices, the newest change to each item wins. Changes made offline sync later.
- Repeating plans are filled in two weeks ahead, and fixed ones reach Google as separate events.
- It syncs while open: on opening, after a change, and every minute. Google sign-in lasts an hour, then it needs a tap to resume.

## Design

Quiet neutral surfaces that follow the device's light or dark setting. The sky timeline is the only colourful part, and the sun marks the time, sets the energy and is the logo.

Redesigned with [unslop](https://x.com/heydamir) by Damir Sokolovsky, CC BY 4.0. Icons are [lucide](https://lucide.dev), ISC licence.

### Accounts

- Signing out saves any changes, then clears that device. The account keeps everything.
- **Delete my planner** removes the data from Google Drive and the device. Calendar events stay.
- `privacy.html` explains this to the people who use it. Put its address in Google Auth Platform, Branding.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The planner: layout, styles and logic |
| `sync.js` | Google sign-in and calendar sync |
| `devices.js` | Keeps signed-in devices the same |
| `tour.js` | The guided tour, on a practice day that is never saved |
| `config.js` | Your Google client ID |
| `sw.js`, `manifest.webmanifest`, `icons/` | Install and offline support |

## Change requests

An issue by the owner titled "Planner request" starts `.github/workflows/planner-request.yml`. Claude makes the change without write access, the checks in `tests/planner.py` run, and a pull request is opened. Nothing goes live until it is merged. Claude use stops at US$20 a month and US$5 a request.

It needs a repository secret, `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) or `ANTHROPIC_API_KEY`.
