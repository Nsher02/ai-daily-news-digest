/** Paste this file into Code.gs in a private Google Apps Script project. */
const DIGEST_REPOSITORY = 'Nsher02/ai-daily-news-digest';
const DIGEST_WORKFLOW = 'daily-digest.yml';
const DIGEST_TIMEZONE = 'America/Chicago';

/** Construct only fixed, non-sensitive diagnostic fields; never retain upstream errors. */
function monitorFailure_(category, endpoint, httpStatus) {
  const error = new Error('Monitor verification failed: ' + category + '.');
  error.monitorDiagnostic = { category: category, endpoint: endpoint };
  if (httpStatus !== undefined) error.monitorDiagnostic.httpStatus = httpStatus;
  return error;
}

/** Log an allowlisted summary only. Never log messages, stacks, tokens, URLs or bodies. */
function logMonitorFailure_(error, entryPoint) {
  const safe = { event: 'digest_monitor_verification_failed', entryPoint: entryPoint };
  const diagnostic = error && error.monitorDiagnostic;
  const categories = [
    'missing_token', 'network_error', 'unauthorized', 'forbidden', 'not_found',
    'rate_limited', 'server_error', 'http_error', 'invalid_json', 'invalid_response',
    'pagination_limit'
  ];
  safe.category = diagnostic && categories.indexOf(diagnostic.category) !== -1
    ? diagnostic.category : 'unexpected_error';
  if (diagnostic && ['runs', 'jobs', 'configuration'].indexOf(diagnostic.endpoint) !== -1) {
    safe.endpoint = diagnostic.endpoint;
  }
  if (diagnostic && Number.isInteger(diagnostic.httpStatus) &&
      diagnostic.httpStatus >= 100 && diagnostic.httpStatus <= 599) {
    safe.httpStatus = diagnostic.httpStatus;
  }
  console.error(JSON.stringify(safe));
}

function githubPages_(path, field, token) {
  const endpoint = field === 'workflow_runs' ? 'runs' : 'jobs';
  const items = [];
  for (let page = 1; page <= 10; page++) {
    let response;
    try {
      response = UrlFetchApp.fetch(
        'https://api.github.com/repos/' + DIGEST_REPOSITORY + path + '&per_page=100&page=' + page,
        {
          headers: {
            Authorization: 'Bearer ' + token,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28'
          },
          muteHttpExceptions: true,
          followRedirects: false
        }
      );
    } catch (error) {
      throw monitorFailure_('network_error', endpoint);
    }
    const status = response.getResponseCode();
    if (status !== 200) {
      const category = status === 401 ? 'unauthorized'
        : status === 403 ? 'forbidden'
        : status === 404 ? 'not_found'
        : status === 429 ? 'rate_limited'
        : status >= 500 ? 'server_error' : 'http_error';
      throw monitorFailure_(category, endpoint, status);
    }
    let data;
    try {
      data = JSON.parse(response.getContentText());
    } catch (error) {
      throw monitorFailure_('invalid_json', endpoint);
    }
    if (!data || !Array.isArray(data[field])) {
      throw monitorFailure_('invalid_response', endpoint);
    }
    items.push(...data[field]);
    if (data[field].length < 100) return items;
  }
  throw monitorFailure_('pagination_limit', endpoint);
}

/** Use the Chicago calendar date, independent of the script project timezone. */
function isDeliveryDay_(now) {
  const day = Utilities.formatDate(now, DIGEST_TIMEZONE, 'yyyy-MM-dd');
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

function inspectDigest_(now, token) {
  const today = Utilities.formatDate(now, DIGEST_TIMEZONE, 'yyyy-MM-dd');
  if (!isDeliveryDay_(now)) return { date: today, status: 'non_delivery_day' };
  const since = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();
  const runs = githubPages_(
    '/actions/workflows/' + DIGEST_WORKFLOW + '/runs?branch=main&created=' + encodeURIComponent('>=' + since),
    'workflow_runs', token
  );
  for (const run of runs) {
    const started = new Date(run.run_started_at || run.created_at);
    if (isNaN(started.getTime())) throw new Error('A GitHub run has an invalid timestamp.');
    const localDay = Utilities.formatDate(started, DIGEST_TIMEZONE, 'yyyy-MM-dd');
    const localTime = Utilities.formatDate(started, DIGEST_TIMEZONE, 'HH:mm');
    // Match send_window.py: early manual tests do not satisfy the morning edition.
    if (run.event === 'workflow_dispatch' && localDay === today && localTime < '07:45') continue;
    const jobs = githubPages_('/actions/runs/' + run.id + '/jobs?filter=all', 'jobs', token);
    const accepted = jobs.some(job => (job.steps || []).some(step =>
      step.name === 'SMTP accepted: ' + today && step.conclusion === 'success'
    ));
    if (accepted) return { date: today, status: 'smtp_accepted', runUrl: run.html_url };
  }
  return { date: today, status: 'missing_digest' };
}

/** Read-only setup check. Logs a result without sending alerts or changing daily state. */
function inspectDigest() {
  try {
    const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
    if (!token) throw monitorFailure_('missing_token', 'configuration');
    const result = inspectDigest_(new Date(), token);
    console.log(JSON.stringify(result));
    return result;
  } catch (error) {
    logMonitorFailure_(error, 'inspectDigest');
    // Apps Script also records thrown exceptions, so replace any upstream message.
    throw new Error('Monitor verification failed. See the safe diagnostic log entry.');
  }
}

/** Trigger entry point. At most one alert per Chicago date after the morning deadline. */
function checkDigest() {
  const now = new Date();
  const today = Utilities.formatDate(now, DIGEST_TIMEZONE, 'yyyy-MM-dd');
  if (!isDeliveryDay_(now)) return;
  if (Utilities.formatDate(now, DIGEST_TIMEZONE, 'HH:mm') < '10:20') return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    if (properties.getProperty('LAST_CHECK_DATE') === today) return;
    const token = properties.getProperty('GITHUB_TOKEN');
    const email = properties.getProperty('ALERT_EMAIL');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Add a valid ALERT_EMAIL under Project Settings > Script properties.');
    }
    let result;
    try {
      if (!token) throw monitorFailure_('missing_token', 'configuration');
      result = inspectDigest_(now, token);
    } catch (error) {
      logMonitorFailure_(error, 'checkDigest');
      // Keep tokens and raw HTTP responses out of logs and alert bodies.
      result = { status: 'verification_failed' };
    }
    if (result.status !== 'smtp_accepted') {
      const message = result.status === 'missing_digest'
        ? 'No eligible SMTP-accepted receipt was found for today’s AI Daily News Digest.'
        : 'The monitor could not check GitHub. Review GitHub availability and the monitor’s token permissions and expiration.';
      MailApp.sendEmail({
        to: email,
        subject: 'AI Daily News Digest monitor — ' + today,
        body: message + '\n\nDate is in America/Chicago.\nWorkflow: https://github.com/' +
          DIGEST_REPOSITORY + '/actions/workflows/' + DIGEST_WORKFLOW,
        name: 'AI Daily News Digest Monitor'
      });
    }
    // Commit only after checking succeeded or the alert was accepted by Google's mail service.
    properties.setProperty('LAST_CHECK_DATE', today);
    properties.setProperty('LAST_CHECK_STATUS', result.status);
  } finally {
    lock.releaseLock();
  }
}
