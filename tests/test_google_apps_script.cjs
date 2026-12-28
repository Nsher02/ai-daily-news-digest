const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');
const source = fs.readFileSync('monitoring/google_apps_script.gs', 'utf8');
function setup({date = "2026-11-12", receipt = true, hour = 16, status = 200, earlyManual = false, failMail = false, networkError = false, malformedJson = false, invalidShape = false, jobsStatus = 200, fullPages = false, invalidRun = false} = {}) {
  const store = {GITHUB_TOKEN: 'offline-token', ALERT_EMAIL: 'reader@example.com'};
  const emails = [];
  const logs = [];
  let requests = 0;
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [`${date}T${hour}:30:00Z`])); } }
  const context = vm.createContext({
    Date: Clock, console: {log(message) {logs.push(message);}, error(message) {logs.push(message);}},
    Utilities: {formatDate(date, zone, pattern) {
      const parts = new Intl.DateTimeFormat('en-GB', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(date);
      const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
      return pattern === 'yyyy-MM-dd' ? `${p.year}-${p.month}-${p.day}` : `${p.hour}:${p.minute}`;
    }},
    PropertiesService: {getScriptProperties: () => ({getProperty: k => store[k], setProperty: (k,v) => {store[k] = v;}})},
    LockService: {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})},
    MailApp: {sendEmail(message) {if (failMail) throw Error('Mail failed'); emails.push(message);}},
    UrlFetchApp: {fetch(url) {
      requests++;
      if (networkError) throw new Error('offline-token reader@example.com private-response');
      const data = url.includes('/jobs?')
        ? {jobs: [{steps: [{name: 'SMTP accepted: 2026-11-12', conclusion: receipt ? 'success' : 'skipped'}]}]}
        : {workflow_runs: [{id: 1, event: earlyManual ? 'workflow_dispatch' : 'schedule', run_started_at: earlyManual ? '2026-11-12T12:00:00Z' : '2026-11-12T13:50:00Z', html_url: 'https://github.com/example/run'}]};
      if (invalidRun && data.workflow_runs) data.workflow_runs[0].run_started_at = 'private-response';
      if (fullPages && data.workflow_runs) data.workflow_runs = Array(100).fill(data.workflow_runs[0]);
      return {
        getResponseCode: () => url.includes('/jobs?') && jobsStatus !== 200 ? jobsStatus : status,
        getContentText: () => malformedJson ? 'offline-token reader@example.com private-response'
          : invalidShape ? 'null' : JSON.stringify(data)
      };
    }}
  });
  vm.runInContext(source, context);
  return {context, store, emails, logs, requests: () => requests};
}
let s = setup();
s.context.checkDigest(); s.context.checkDigest();
assert.equal(s.emails.length, 0); assert.equal(s.store.LAST_CHECK_STATUS, 'smtp_accepted'); assert.equal(s.requests(), 2);
s = setup({receipt: false}); s.context.checkDigest(); s.context.checkDigest(); assert.equal(s.emails.length, 1);
s = setup({status: 403}); s.context.checkDigest(); assert.equal(s.store.LAST_CHECK_STATUS, 'verification_failed'); assert.equal(s.emails.length, 1);
s = setup({hour: 14}); s.context.checkDigest(); assert.equal(s.requests(), 0); assert.equal(s.emails.length, 0);
s = setup({earlyManual: true}); s.context.checkDigest(); assert.equal(s.emails.length, 1);
s = setup({receipt: false}); s.context.inspectDigest(); assert.equal(s.emails.length, 0); assert.equal(s.store.LAST_CHECK_DATE, undefined);
s = setup({receipt: false, failMail: true}); assert.throws(() => s.context.checkDigest()); assert.equal(s.store.LAST_CHECK_DATE, undefined);

function diagnostic(instance) {
  const line = instance.logs.find(value => value.includes('digest_monitor_verification_failed'));
  assert.equal(typeof line, 'string');
  const safe = JSON.parse(line);
  const output = JSON.stringify(instance.logs);
  assert.equal(/offline-token|reader@example.com|private-response/.test(output), false);
  assert.equal(Object.keys(safe).every(key => ['event', 'entryPoint', 'category', 'endpoint', 'httpStatus'].includes(key)), true);
  return safe;
}
for (const [status, category] of [[401, 'unauthorized'], [403, 'forbidden'], [404, 'not_found'], [429, 'rate_limited'], [503, 'server_error'], [302, 'http_error']]) {
  s = setup({status});
  assert.throws(() => s.context.inspectDigest(), /See the safe diagnostic log entry/);
  const safe = diagnostic(s);
  assert.equal(safe.category, category);
  assert.equal(safe.httpStatus, status);
  assert.equal(safe.endpoint, 'runs');
  assert.equal(safe.entryPoint, 'inspectDigest');
  assert.equal(s.emails.length, 0);
  assert.equal(s.store.LAST_CHECK_DATE, undefined);
}
for (const [options, category] of [
  [{networkError: true}, 'network_error'],
  [{malformedJson: true}, 'invalid_json'],
  [{invalidShape: true}, 'invalid_response'],
  [{fullPages: true}, 'pagination_limit'],
  [{invalidRun: true}, 'unexpected_error']
]) {
  s = setup(options);
  assert.throws(() => s.context.inspectDigest(), /See the safe diagnostic log entry/);
  const safe = diagnostic(s);
  assert.equal(safe.category, category);
  assert.equal(safe.httpStatus, undefined);
  assert.equal(s.emails.length, 0);
  assert.equal(s.store.LAST_CHECK_DATE, undefined);
}
s = setup({jobsStatus: 503});
assert.throws(() => s.context.inspectDigest());
assert.equal(diagnostic(s).endpoint, 'jobs');
s = setup(); delete s.store.GITHUB_TOKEN;
assert.throws(() => s.context.inspectDigest());
assert.equal(diagnostic(s).category, 'missing_token');
assert.equal(diagnostic(s).endpoint, 'configuration');
assert.equal(s.requests(), 0);
s = setup({networkError: true});
s.context.checkDigest(); s.context.checkDigest();
assert.equal(diagnostic(s).category, 'network_error');
assert.equal(diagnostic(s).entryPoint, 'checkDigest');
assert.equal(s.emails.length, 1);
assert.equal(s.store.LAST_CHECK_STATUS, 'verification_failed');
assert.equal(s.emails[0].body.startsWith('The monitor could not check GitHub.'), true);
assert.equal(s.emails[0].body.includes('private-response'), false);
s = setup();
s.context.inspectDigest();
assert.equal(s.logs.length, 1);
assert.equal(s.emails.length, 0);
assert.equal(s.store.LAST_CHECK_DATE, undefined);
// Even unexpected upstream exceptions must not escape via Apps Script's own exception log.
s = setup();
s.context.inspectDigest_ = () => {throw new Error('offline-token private-response');};
assert.throws(() => s.context.inspectDigest(), /See the safe diagnostic log entry/);
assert.equal(diagnostic(s).category, 'unexpected_error');
for (const date of ['2026-12-19', '2026-12-20', '2026-03-08', '2026-11-01']) {
  s = setup({date});
  s.context.checkDigest();
  assert.equal(s.requests(), 0);
  assert.equal(s.emails.length, 0);
  assert.equal(s.store.LAST_CHECK_DATE, undefined);
  assert.equal(s.context.inspectDigest().status, 'non_delivery_day');
  assert.equal(s.requests(), 0);
}
// UTC Monday is still Sunday in Chicago; UTC Saturday can still be Friday.
s = setup({date: '2026-12-21', hour: '03'});
s.context.checkDigest();
assert.equal(s.context.inspectDigest().status, 'non_delivery_day');
assert.equal(s.requests(), 0);
s = setup({date: '2026-12-19', hour: '03'});
assert.equal(s.context.inspectDigest().status, 'missing_digest');
assert.equal(s.requests() > 0, true);
console.log('29 mocked monitor scenarios passed. No network calls or email sends.');
