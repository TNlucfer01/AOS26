// AOS26: the link in a Student login message, "…/student-app#login=<key>" (D-106). The
// key is after the #, so the browser never sends it to a server; this page hands it
// to the Student app, which logs in with it.

/** The key in the address's hash, or null. */
export function loginKeyIn(hash) {
  const key = new URLSearchParams(hash.replace(/^#/, '')).get('login');
  // A signed note: three parts of letters, digits, - and _. Anything else isn't ours.
  return key && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(key) ? key : null;
}

/**
 * Opens the Student app with the key. An Android intent address names the app, so no
 * other app can take the key (aos_student_app's AndroidManifest.xml has the same words).
 * Without the app the phone stays on `page`, and not on a Play Store page that isn't there.
 */
export function openAppAddress(key, page) {
  const back = encodeURIComponent(`${page}#login=${key}`);
  return (
    `intent://login?key=${key}#Intent;scheme=aos26student;` +
    `package=com.markitech.aos_student_app;S.browser_fallback_url=${back};end`
  );
}
