# Late start planner

A day planner that rebuilds itself when you oversleep or run low on energy. It is an installable web app with no build step and no server.

- **I overslept** keeps fixed plans and moves the rest to free gaps, or to tomorrow.
- **Energy slider** lightens today and spreads the rest over the next three days.
- **Sign in with Google** keeps every device the same, and syncs fixed plans with Google Calendar both ways.
- Also: quick add, to-dos, calendar, habits, goals, money, self care, memories, focus timer, water, mood and sleep.

Everything is saved on the device. Once signed in, a copy is kept in a private app folder in the person's own Google Drive, which their other devices read. There is no other server.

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
- Only fixed plans go to Google. Flexible plans and the sample day stay in the planner.
- It only changes or deletes events that it created.
- If a plan changed in both places, the planner's version wins.
- Between devices, the newest change to each item wins. Changes made offline sync later.
- It syncs while open: on opening, after a change, and every minute. Google sign-in lasts an hour, then it needs a tap to resume.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The planner: layout, styles and logic |
| `sync.js` | Google sign-in and calendar sync |
| `devices.js` | Keeps signed-in devices the same |
| `config.js` | Your Google client ID |
| `sw.js`, `manifest.webmanifest`, `icons/` | Install and offline support |
