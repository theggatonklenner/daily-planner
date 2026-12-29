// Keeps a private list of who has signed in to the planner, in a private Google Sheet.
// It also passes change requests to Claude from people with "yes" in the "Can ask for changes" column.
// It is sent proof of who someone is (a Google ID token) and any request they type: no plans, notes or calendar.
const CLIENT = '1094201183353-3cdmai548a43t2nkqa8tiim1lehf53i2.apps.googleusercontent.com';
const HEAD = ['Name', 'Email', 'First signed in', 'Last opened', 'Times opened', 'Can ask for changes', 'Account ID'];
const REPO = 'theggatonklenner/daily-planner', REQUESTS_A_DAY = 5;
// The ID of the Google Sheet to use. Leave empty if this script was made from inside the sheet.
const SHEET = '';
const openBook = () => SHEET ? SpreadsheetApp.openById(SHEET) : SpreadsheetApp.getActive();

// Run this once, by hand, to set up the sheet and give permission.
function setup() {
  const s = openBook().getSheets()[0];
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });
  if (s.getLastRow()) return;
  s.appendRow(HEAD); s.setFrozenRows(1); s.getRange(1, 1, 1, HEAD.length).setFontWeight('bold');
}

// Opens a "Planner request" issue, which starts the build. Needs a script property called GITHUB_TOKEN:
// a fine-grained GitHub token for this one repository, with only Issues set to read and write.
function build(text) {
  const props = PropertiesService.getScriptProperties(), key = props.getProperty('GITHUB_TOKEN');
  const day = 'sent ' + Utilities.formatDate(new Date(), 'Australia/Sydney', 'yyyy-MM-dd'), sent = Number(props.getProperty(day) || 0);
  if (!key) return { ok: false };
  if (sent >= REQUESTS_A_DAY) return { ok: false, full: true };
  const clean = text.replace(/@/g, '@\u200b'); // so nobody on GitHub is notified by accident
  const r = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + '/issues', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ title: 'Planner request: ' + clean.split('\n')[0].slice(0, 60), body: clean })
  });
  if (r.getResponseCode() !== 201) { console.error('GitHub answered ' + r.getResponseCode()); return { ok: false } }
  props.setProperty(day, String(sent + 1));
  return { ok: true };
}

function doPost(e) {
  const reply = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  let ask;
  try { ask = JSON.parse(e.postData.contents) } catch (x) { return reply({ ok: false }) }
  // Google checks that the token is real and not expired.
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(ask.id)), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return reply({ ok: false });
  const p = JSON.parse(r.getContentText());
  if (p.aud !== CLIENT || String(p.email_verified) !== 'true' || !p.sub) return reply({ ok: false });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const book = openBook(), s = book.getSheets()[0], now = new Date();
    const text = v => "'" + String(v || '').slice(0, 200); // always text, never a formula
    const n = s.getLastRow(), ids = n > 1 ? s.getRange(2, 7, n - 1, 1).getValues().map(x => String(x[0])) : [];
    const row = ids.indexOf(String(p.sub)) + 2;
    if (ask.gone) { if (row > 1) s.deleteRow(row); return reply({ ok: true }) }
    const owner = Session.getEffectiveUser().getEmail().toLowerCase() === String(p.email).toLowerCase();
    const may = owner || (row > 1 && /^y(es)?$/i.test(String(s.getRange(row, 6).getValue()).trim()));
    if (ask.change !== undefined) { const q = String(ask.change).trim().slice(0, 3000); return reply(may && q ? build(q) : { ok: false }) }
    if (row > 1) {
      s.getRange(row, 1, 1, 2).setValues([[text(p.name), text(p.email)]]);
      s.getRange(row, 4, 1, 2).setValues([[now, Number(s.getRange(row, 5).getValue()) + 1]]);
    } else s.appendRow([text(p.name), text(p.email), now, now, 1, '', text(p.sub)]);
    const key = !!PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
    return reply({ ok: true, ask: may && key, ...(owner && { sheet: book.getUrl() }) });
  } finally { lock.releaseLock() }
}
