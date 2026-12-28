"""Offline coverage for weekday-only delivery and Monday's weekend coverage."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import digest
import send_window


def instant(value):
    return datetime.fromisoformat(value).replace(tzinfo=timezone.utc)


class WeekdayDeliveryTests(unittest.TestCase):
    def test_weekend_boundaries_use_chicago_calendar(self):
        cases = [
            ('2026-12-19T03:00', True),   # still Friday evening
            ('2026-12-19T13:50', False),  # Saturday morning
            ('2026-12-20T13:50', False),  # Sunday morning
            ('2026-12-21T03:00', False),  # still Sunday evening
            ('2026-12-21T13:50', True),   # Monday morning
            ('2026-03-08T12:50', False),  # DST transition Sunday
            ('2026-11-01T13:50', False),  # DST transition Sunday
        ]
        for stamp, weekday in cases:
            with self.subTest(stamp=stamp):
                local = instant(stamp).astimezone(send_window.TZ)
                self.assertEqual(local.weekday() < 5, weekday)
                if not weekday:
                    self.assertFalse(send_window.decide(instant(stamp), [])[0])
                    self.assertIsNone(send_window.missing_digest_alert(instant(stamp), []))

    def test_all_workflow_triggers_skip_weekends_without_github_calls(self):
        for event, trigger in [('schedule', ''), ('workflow_dispatch', 'external-schedule'), ('workflow_dispatch', 'manual')]:
            with self.subTest(event=event, trigger=trigger), tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / 'output'
                with patch.dict('os.environ', {'EVENT_NAME': event, 'TRIGGER': trigger, 'GITHUB_OUTPUT': str(output)}, clear=True), patch.object(send_window, 'datetime') as clock, patch.object(send_window, 'recent_runs') as runs, patch('builtins.print'):
                    clock.now.return_value = instant('2026-12-19T13:50')
                    send_window.main()
                self.assertEqual(output.read_text(), 'skip=true\n')
                runs.assert_not_called()

    def test_direct_weekend_runs_do_not_prepare_or_send(self):
        for args in [[], ['--prepare-only'], ['--send-prepared']]:
            with self.subTest(args=args), patch('sys.argv', ['digest.py', *args]), patch.object(digest, 'load_dotenv'), patch.object(digest, 'datetime') as clock, patch.object(digest, 'fetch_all') as fetch, patch.object(digest, 'load_prepared_edition') as prepared, patch.object(digest, 'send_email') as send, patch.object(digest, 'record_outcome') as record:
                clock.now.return_value = instant('2026-12-19T13:50').astimezone(send_window.TZ)
                digest.main()
                fetch.assert_not_called()
                prepared.assert_not_called()
                send.assert_not_called()
                record.assert_not_called()

    def test_monday_window_covers_both_weekend_days_and_dst(self):
        settings = digest.load_config()['settings']
        for monday in ['2026-12-21T13:50', '2026-03-09T12:50', '2026-11-02T13:50']:
            now = instant(monday)
            cutoff = digest.news_cutoff(settings, now)
            self.assertEqual(now - cutoff, timedelta(hours=74))
            saturday = (now.astimezone(send_window.TZ) - timedelta(days=2)).replace(hour=0, minute=0)
            self.assertLessEqual(cutoff, saturday.astimezone(timezone.utc))
        self.assertGreaterEqual(settings['story_history_hours'], 96)

    def test_weekday_window_and_timezone_boundary(self):
        settings = digest.load_config()['settings']
        tuesday = instant('2026-12-22T13:50')
        self.assertEqual(tuesday - digest.news_cutoff(settings, tuesday), timedelta(hours=26))
        monday_evening = instant('2026-12-22T03:00')
        self.assertEqual(monday_evening - digest.news_cutoff(settings, monday_evening), timedelta(hours=74))

    def test_feed_collection_uses_monday_cutoff(self):
        config = digest.load_config()
        config['feeds'] = [{'name': 'Mock feed', 'max_items': 15}]
        now = instant('2026-12-21T13:50')
        with patch.object(digest, 'datetime') as clock, patch.object(digest, 'fetch_feed', return_value=[]) as fetch:
            clock.now.return_value = now
            digest.fetch_all(config)
        self.assertEqual(fetch.call_args.args[2], now - timedelta(hours=74))
        self.assertEqual(fetch.call_args.args[0]['max_items'], 15)

    def test_friday_story_stays_suppressed_on_monday(self):
        settings = digest.load_config()['settings']
        now = instant('2026-12-21T14:50')
        item = {'title': 'Previously covered release', 'link': 'https://example.com/release', 'source': 'Example'}
        history = [{'edition': '2026-12-18', 'urls': [item['link']], 'titles': [item['title']]}]
        with patch.object(digest, 'datetime', wraps=datetime) as clock, patch.object(digest, 'is_manual_run', return_value=False):
            clock.now.return_value = now
            self.assertEqual(digest.apply_story_history_filter([item], settings=settings, history=history), [])
