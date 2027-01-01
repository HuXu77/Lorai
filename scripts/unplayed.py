#!/usr/bin/env python3
"""Cards with an ability (more than keywords) that no play test in src/tests/engine names, oldest set first.
  scripts/unplayed.py             how many, per set
  scripts/unplayed.py 50 [set]    the next 50 (of that set) with their text
Cards that share their wording with a card that is named count as played."""
import collections, json, os, re, sys
os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/..')
skip = re.compile(r'guard|parse-dump|target-alias|no-duplicate|integrity')  # these read cards, they don't play them
tests = ''.join(open(os.path.join(d, f)).read() for d, _, fs in os.walk('src/tests/engine') for f in fs if not skip.search(f)).replace("\\'", "'")
cards, played = {}, set()
def words(card):
    texts = [a.get('effect') or a.get('fullText', '') for a in card.get('abilities', []) if a.get('type') != 'keyword']
    text = ' '.join(texts + (card.get('effects') or []))
    return re.sub(r'\s+', ' ', re.sub(r'\([^)]*\)', '', text)).strip()
for card in json.load(open('allCards.json'))['cards']:
    text = words(card)
    if not text: continue
    if card['fullName'] in tests: played.add((card['type'], text))
    cards.setdefault(card['fullName'], (card, text))
left = [(c, t) for c, t in cards.values() if (c['type'], t) not in played]
if len(sys.argv) < 2:
    print(len(left), 'of', len(cards), dict(collections.Counter(c['setCode'] for c, _ in left)))
else:
    if len(sys.argv) > 2: left = [(c, t) for c, t in left if c['setCode'] == sys.argv[2]]
    for c, t in left[:int(sys.argv[1])]:
        stats = f" {c.get('strength', '-')}/{c.get('willpower', '-')}/{c.get('lore', '-')}" if c['type'] != 'Action' else ''
        print(f"{c['fullName']} [{c['type'][:4]} {c['cost']}{stats} {c.get('subtypesText', '')}] {t}")
