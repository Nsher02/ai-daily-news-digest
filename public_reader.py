"""Export an allowlisted public news edition; never publish private delivery files."""
import argparse
from datetime import date
import json
import re
from pathlib import Path
import shutil
from urllib.parse import urlsplit
from urllib.request import urlopen
from urllib.error import HTTPError

MAX_BYTES = 4_000_000


def text(value, limit=16000):
    return value[:limit] if isinstance(value, str) else ''


def safe_url(value):
    value = text(value, 2048)
    try:
        url = urlsplit(value)
        if url.scheme in ('https', 'http') and url.hostname and not url.username and not url.password and '@' not in value:
            return value
    except ValueError:
        pass
    return ''


def public_edition(digest, digest_date, title, quality='full', sample=False):
    date.fromisoformat(digest_date)
    sections = []
    for section in digest.get('sections', [])[:10]:
        stories = []
        for story in section.get('stories', [])[:20]:
            links = [{'source': text(link.get('source'), 120), 'url': safe_url(link.get('url'))}
                     for link in story.get('links', [])[:10] if isinstance(link, dict)]
            links = [link for link in links if link['url']]
            if not links and safe_url(story.get('url')):
                links = [{'source': 'Original source', 'url': safe_url(story['url'])}]
            stories.append({'headline': text(story.get('headline'), 300),
                            'summary': text(story.get('summary')), 'links': links})
        if stories:
            sections.append({'name': text(section.get('name'), 120), 'stories': stories})
    return {'date': digest_date, 'title': text(title, 300), 'tldr': text(digest.get('tldr'), 3000),
            'sections': sections, 'quality': quality if quality in ('full', 'pass_1', 'pass_2', 'partial_pass_2', 'raw_headlines') else 'unknown',
            'sample': bool(sample)}


def sanitize_edition(edition):
    return public_edition(edition, edition['date'], edition.get('title'), edition.get('quality'), edition.get('sample', False))


def previous_archive(url):
    if not url:
        return []
    try:
        with urlopen(url, timeout=20) as response:
            raw = response.read(MAX_BYTES + 1)
    except HTTPError as error:
        if error.code == 404:
            return []
        raise RuntimeError('Public archive could not be read; preserve the existing deployment.') from None
    if len(raw) > MAX_BYTES:
        raise ValueError('Public archive exceeds size limit')
    payload = json.loads(raw)
    if payload.get('version') != 1 or not isinstance(payload.get('editions'), list):
        raise ValueError('Unexpected public archive format')
    return [sanitize_edition(item) for item in payload['editions'][:30]]


def legacy_news(private):
    """Bootstrap only explicit news sections from the existing plain-text renderer."""
    sections, current, story = [], None, None
    names = {'Top stories', 'AI models & labs', 'Industry & funding', 'Policy & society', 'Research & tools'}
    tldr = ''
    for line in text(private.get('text_body'), 500000).splitlines():
        if line.startswith('TL;DR: ') and current is None:
            tldr = line[7:]
        if line.startswith('== ') and line.endswith(' =='):
            name = line[3:-3]
            current = {'name': name, 'stories': []} if name in names else None
            story = None
            if current is not None:
                sections.append(current)
        elif current is not None and line.startswith('* '):
            story = {'headline': line[2:], 'summary': '', 'links': []}
            current['stories'].append(story)
        elif story is not None:
            link = re.fullmatch(r'  (.+?): (https?://\S+)', line)
            if link:
                story['links'].append({'source': link[1], 'url': link[2]})
            elif not story['links']:
                story['summary'] += ('\n' if story['summary'] else '') + line.strip()
    if not sections:
        return None
    return public_edition({'sections': sections, 'tldr': tldr}, private['digest_date'],
                          'AI Daily News Digest', private.get('quality', 'unknown'))


def build(output, prepared=None, previous=None, demo=None):
    output = Path(output)
    if output.exists():
        raise ValueError('Build destination must be new')
    editions = previous_archive(previous)
    if prepared and Path(prepared).exists():
        private = json.loads(Path(prepared).read_text())
        if private.get('delivery_status') == 'smtp_accepted':
            edition = sanitize_edition(private['public_edition']) if private.get('public_edition') else legacy_news(private)
            if edition:
                editions = [edition] + [item for item in editions if item['date'] != edition['date']]
    if demo:
        snapshot = json.loads(Path(demo).read_text())
        editions = [public_edition(snapshot['digest'], snapshot['date'][:10], 'Sample briefing — fictional stories', sample=True)]
    editions = sorted(editions, key=lambda item: item['date'], reverse=True)[:30]
    print('Public reader edition dates: ' + ', '.join(item['date'] for item in editions))
    shutil.copytree(Path(__file__).parent / 'web', output)
    (output / 'data').mkdir()
    (output / 'data/editions.json').write_text(json.dumps({'version': 1, 'editions': editions}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', required=True)
    parser.add_argument('--prepared')
    parser.add_argument('--previous')
    parser.add_argument('--demo', help='Use an explicitly fictional replay for local previews only')
    args = parser.parse_args()
    build(args.output, args.prepared, args.previous, args.demo)


if __name__ == '__main__':
    main()
