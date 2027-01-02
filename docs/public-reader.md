# Public installable reader

The reader is a static PWA hosted by GitHub Pages, using the existing GitHub account
and its free `github.io` URL. No login, domain, subscription, new hosting account, or
AI API key on the phone is required. Anyone can read or copy published news editions.

## Phone installation

Open the Pages URL in normal Safari. Tap **Share → Add to Home Screen**, then open the
new AI Daily icon. Android browsers can use the install button or browser install menu.
After opening an edition online it can be read offline. The app checks for updates on opening, returning to it, regaining connectivity, or choosing Today.
The screen shows the edition date and warns when an older/cached edition is displayed.
Bookmarks are local to the device, not synchronized; browser storage can be cleared.

## Publishing and transition

The existing weekday email workflow still runs unchanged. It now includes an explicitly
allowlisted public edition inside its encrypted prepared state. Only SMTP-accepted
editions are eligible for publication during this transition. `Publish public reader`
runs after successful digest workflows, or can be dispatched manually without generating
news, calling an AI model, or sending email. Failed/skipped daily runs do not fabricate
new editions. For the first installation, the exporter can extract only the explicit news sections
from an accepted edition's existing plain-text rendering. It ignores the header, subject,
HTML, and all delivery metadata. If no supported edition exists, the reader shows an
awaiting-first-edition screen. New editions use the structured allowlisted public payload.

The publisher restores trusted encrypted state using the existing provenance checks,
exports only public news fields into a separate build directory, and packages only that
directory. Recipient/sender fields, SMTP identifiers, raw article evidence, private state,
and keys are excluded. The build job can read artifacts; only the separate deployment
job receives Pages and OIDC write permissions. It has no credential or encryption secret.
The browser uses text nodes, a restrictive Content Security Policy, same-origin fetches,
and no third-party scripts, trackers, remote fonts, or automatic publisher image loads.
Source links open the publisher with no referrer.

The current site archive supplies up to 30 public editions for subsequent builds. Archive
errors stop publication rather than silently removing history. A missing archive (404)
means a new site. Its availability still depends on GitHub; offline access depends on
browser storage and a prior successful visit. Public deployment artifacts contain public
news only. Existing encrypted delivery artifacts remain encrypted and separate.

**Email remains active until the owner confirms that the phone app works.** Disabling
email later requires a separate web-only generation/receipt path and monitor update;
turning off SMTP alone would stop this transition publisher from accepting new editions.

## GitHub setup

1. Keep main's existing required checks and bypass restrictions.
2. Add `actions/deploy-pages@*` to the existing restricted Actions allowlist. Keep SHA
   pinning required and all other entries unchanged. Workflow files pin exact action SHAs.
3. In **Settings → Pages**, choose **GitHub Actions** as the publishing source.
4. Run **Publish public reader** on main. This does not send email or call AI providers.
5. Check the deployment URL and open the reader on the phone before changing delivery.

No private data files should be attached to the release or copied into `web/`. Never
publish `.digest-state`, a prepared email document, or a decrypted recovery archive.

## Local preview and tests

```sh
python public_reader.py --output /tmp/ai-daily-preview --demo docs/sample-digest.json
python -m http.server 8080 --directory /tmp/ai-daily-preview
```

The demo uses existing fictional stories and labels them as a sample. Do not confuse it
with a live edition. Test exporter privacy/archive behavior with the Python suite.
Check frontend syntax with `node --check web/app.js` and `node --check web/sw.js`.

## Models

The PWA reads precomputed summaries; visitor traffic makes no AI calls and does not use
model quotas. Gemini with Groq fallback is retained. Another hosted model normally needs
its own provider account/API key, and quality should be compared on the same news fixtures
before changing the production chain. A different free endpoint is not a guarantee of
higher quality or availability. No provider was changed for this feature.

## Reader appearance

The reader uses a black canvas, bold system typography, rounded charcoal story cards,
scrollable edition-topic pills, and a floating translucent Today/Editions/Saved bar.
Topic pills jump to actual sections. Saved stays device-local. Publisher photos and
Apple logos are not copied into the app; full summaries and source links remain visible.

The Today tab uses a diagonal news mark; Editions uses the filled stacked-card icon
from the supplied navigation reference. The selected tab stays highlighted during
refreshes, bookmark changes, and edition selection, and survives reloads and browser restarts. Choosing a different tab changes the highlight.

State recovery orders trusted artifacts by GitHub upload time, not numeric IDs; for
equal timestamps the final snapshot takes priority over the pre-send snapshot. The
publisher logs only public edition dates so a stale publication can be diagnosed safely.
Refreshing Today selects the newest published edition; browsing Editions retains the
chosen edition when it is still available.

## Browsing edition dates

Editions opens a horizontally scrollable row of date widgets, newest first. Swipe the
row or use a trackpad, scrollbar, or keyboard to find a date; tap it to open that digest
below the row. The selected date and Editions tab stay highlighted. Today returns to
the newest edition. The old date dropdown, top Saved shortcut, update/install strip,
and top-right refresh button have been removed. Offline and update-failure notices
remain available when relevant. No AI calls are made when checking published data.

## Remembering your reading position

The reader stores your tab, edition date, vertical reading position, and horizontal date-row
position in browser local storage. Each tab/edition has its own position, including Saved.
It saves during scrolling and when leaving the page, then restores after the content loads
on reopening. Background updates retain the open edition and position. Tap Today to open
the newest edition; selecting an archive date restores that date's prior position. A visible
story anchor helps keep your place when layout changes. Browser storage is device-local;
clearing it removes these positions. An edition must still exist in the published archive.
