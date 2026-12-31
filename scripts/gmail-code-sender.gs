/**
 * Sends Lifeora's sign-in codes from your own Gmail. It lives in your Google account, not on the Lifeora server.
 * It can only send this one fixed email. It cannot read your mail, and it does nothing without the key.
 * How to set it up: SETUP.md, "Sign-in codes by email".
 */

/** Run this once. It makes the key and shows it in the log below. Running it again shows the same key. */
function setUp() {
  var store = PropertiesService.getScriptProperties(), key = store.getProperty('KEY');
  if (!key) { key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); store.setProperty('KEY', key); }
  console.log('Emails you can still send today: ' + MailApp.getRemainingDailyQuota());
  console.log('MAIL_SCRIPT_KEY=' + key);
}

/** Lifeora calls this when someone asks for a code. */
function doPost(e) {
  var say = function (x) { return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON); };
  try {
    var q = JSON.parse(e.postData.contents), key = PropertiesService.getScriptProperties().getProperty('KEY');
    if (!key || q.key !== key) return say({ ok: false, why: 'key' });
    if (!/^\d{6}$/.test(q.code) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(q.to)) return say({ ok: false, why: 'request' });
    if (MailApp.getRemainingDailyQuota() < 1) return say({ ok: false, why: 'limit' });
    MailApp.sendEmail({
      to: q.to, name: 'Lifeora', subject: 'Your Lifeora code: ' + q.code,
      body: 'Your Lifeora sign-in code is ' + q.code + '.\nIt works for 10 minutes. Do not share it with anyone.\nIf you did not ask for it, you can ignore this email.\n\nआपका Lifeora कोड है ' + q.code + '।\nयह 10 मिनट तक काम करेगा। इसे किसी को न बताएँ।',
    });
    return say({ ok: true });
  } catch (err) { console.error(err); return say({ ok: false, why: 'failed' }); }
}
