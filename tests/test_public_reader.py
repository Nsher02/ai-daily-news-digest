"""No network or email: public export boundaries and archive behavior."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import public_reader as reader


class PublicReaderTests(unittest.TestCase):
    def edition(self):
        return reader.public_edition({'tldr': 'Briefing', 'sections': [{'name': 'Top stories', 'stories': [
            {'headline': '<script>evil()</script>', 'summary': 'Public summary', 'links': [
                {'source': 'Example', 'url': 'https://example.com/story'},
                {'source': 'bad', 'url': 'javascript:alert(1)'},
                {'source': 'private', 'url': 'https://user:password@example.com'}],
             'article': {'text': 'private raw article'}, 'recipient': 'PRIVATE_SENTINEL'}]}]},
            '2026-12-30', 'News')

    def test_export_allowlist_excludes_delivery_fields_and_unsafe_links(self):
        edition = self.edition()
        self.assertNotIn('PRIVATE_SENTINEL', json.dumps(edition))
        self.assertNotIn('private raw article', json.dumps(edition))
        self.assertEqual(len(edition['sections'][0]['stories'][0]['links']), 1)
        for url in ['javascript:alert(1)', 'data:text/html,unsafe', '//example.com', 'https://reader@example.com']:
            self.assertEqual(reader.safe_url(url), '')
        self.assertEqual(reader.text({'secret': 'PRIVATE_SENTINEL'}), '')

    def test_build_upload_tree_never_contains_private_state(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            prepared = root / 'prepared.json'
            prepared.write_text(json.dumps({'delivery_status': 'smtp_accepted', 'public_edition': self.edition(),
                                            'recipient': 'PRIVATE_SENTINEL', 'html_body': 'PRIVATE_SENTINEL',
                                            'sender': 'PRIVATE_SENTINEL', 'message_id': 'PRIVATE_SENTINEL'}))
            output = root / 'site'
            reader.build(output, prepared)
            content = (output / 'data/editions.json').read_text()
            self.assertNotIn('PRIVATE_SENTINEL', content)
            self.assertEqual(json.loads(content)['editions'][0]['date'], '2026-12-30')
            self.assertFalse((output / 'prepared.json').exists())
            self.assertFalse((output / '.digest-state').exists())
            self.assertTrue((output / 'sw.js').exists())

    def test_unaccepted_editions_are_not_published(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            prepared = root / 'prepared.json'
            prepared.write_text(json.dumps({'delivery_status': 'sending', 'public_edition': self.edition()}))
            reader.build(root / 'site', prepared)
            self.assertEqual(json.loads((root / 'site/data/editions.json').read_text())['editions'], [])

    def test_archive_keeps_history_without_duplicate_dates(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            old = {**self.edition(), 'date': '2026-12-29'}
            prepared = root / 'prepared.json'
            prepared.write_text(json.dumps({'delivery_status': 'smtp_accepted', 'public_edition': self.edition()}))
            with patch.object(reader, 'previous_archive', return_value=[old, self.edition()]):
                reader.build(root / 'site', prepared, 'https://example.com/archive')
            self.assertEqual([e['date'] for e in json.loads((root / 'site/data/editions.json').read_text())['editions']], ['2026-12-30', '2026-12-29'])

    def test_pages_secret_and_write_permissions_are_separated(self):
        import yaml
        workflow = yaml.load(Path('.github/workflows/pages.yml').read_text(), Loader=yaml.BaseLoader)
        self.assertNotIn('pull_request', workflow['on'])
        self.assertNotIn('push', workflow['on'])
        self.assertNotIn('contents', workflow['jobs']['deploy']['permissions'])
        secrets = [s for s in workflow['jobs']['build']['steps'] if 'DIGEST_STATE_KEY' in s.get('env', {})]
        self.assertEqual(len(secrets), 1)
        self.assertEqual(secrets[0]['name'], 'Restore trusted encrypted state')
        self.assertIn("head_branch == 'main'", workflow['jobs']['build']['if'])
        self.assertNotIn('secrets.', json.dumps(workflow['jobs']['deploy']))

    def test_frontend_uses_text_nodes_and_relative_install_scope(self):
        app = Path('web/app.js').read_text()
        self.assertNotIn('innerHTML', app)
        self.assertNotIn('eval(', app)
        self.assertTrue(Path('web/icons/icon-192.png').read_bytes().startswith(b'\x89PNG'))
        manifest = json.loads(Path('web/manifest.webmanifest').read_text())
        self.assertEqual(manifest['start_url'], './')
        self.assertEqual(manifest['scope'], './')
        self.assertEqual(manifest['display'], 'standalone')
        worker = Path('web/sw.js').read_text()
        assets = worker.split('const ASSETS = ', 1)[1].split(';', 1)[0]
        self.assertIn('./data/editions.json', assets)

    def test_legacy_email_bootstrap_only_extracts_explicit_news_sections(self):
        private = {'digest_date': '2026-12-30', 'recipient': 'PRIVATE_SENTINEL',
                   'html_body': 'PRIVATE_SENTINEL', 'subject': 'PRIVATE_SENTINEL',
                   'text_body': 'PRIVATE_SENTINEL\n\nTL;DR: Public overview\n\n== Top stories ==\n* Public headline\n  Public summary\n\nSecond paragraph.\n  Example: https://example.com/story\nPRIVATE_SENTINEL\n'}
        edition = reader.legacy_news(private)
        self.assertNotIn('PRIVATE_SENTINEL', json.dumps(edition))
        self.assertEqual(edition['sections'][0]['stories'][0]['summary'], 'Public summary\n\nSecond paragraph.')
        self.assertEqual(edition['sections'][0]['stories'][0]['links'][0]['url'], 'https://example.com/story')
        self.assertIsNone(reader.legacy_news({**private, 'text_body': 'PRIVATE_SENTINEL'}))
