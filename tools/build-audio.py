"""Records every Albanian text of the course with Microsoft's neural voices (edge-tts).

    pip install edge-tts
    node tools/audio-list.mjs > list.json
    python tools/build-audio.py list.json

Writes audio/a/<key>.mp3 (Anila, female), audio/i/<key>.mp3 (Ilir, male) and audio/index.json.
Existing files are kept, so rerunning only records what is new.
"""
import asyncio, json, os, re, sys
import edge_tts

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
VOICES = {'a': 'sq-AL-AnilaNeural', 'i': 'sq-AL-IlirNeural'}
RATE = '-8%'


def spoken(text):
    t = re.sub(r'\([^)]*\)', ' ', text)          # English asides in brackets are not read
    t = re.sub(r'\s*/\s*', ', ', t)               # "i tij / e tij" -> short pause
    t = t.replace('—', ', ').replace('–', ', ')
    return re.sub(r'\s+', ' ', t).strip(' ,')


async def record(item, sem, failed):
    path = os.path.join(ROOT, 'audio', item['voice'], item['key'] + '.mp3')
    if os.path.exists(path) and os.path.getsize(path) > 500:
        return
    text = spoken(item['text'])
    if not text:
        return
    async with sem:
        for attempt in range(4):
            try:
                await edge_tts.Communicate(text, VOICES[item['voice']], rate=RATE).save(path)
                if os.path.getsize(path) > 500:
                    return
            except Exception as e:  # noqa: BLE001
                err = e
                await asyncio.sleep(1.5 * (attempt + 1))
        if os.path.exists(path):
            os.remove(path)
        failed.append((item['text'], str(err) if 'err' in dir() else 'empty'))


async def main():
    items = json.load(open(sys.argv[1], encoding='utf-8'))
    for v in VOICES:
        os.makedirs(os.path.join(ROOT, 'audio', v), exist_ok=True)
    sem, failed = asyncio.Semaphore(8), []
    await asyncio.gather(*(record(it, sem, failed) for it in items))
    index = {v: sorted(f[:-4] for f in os.listdir(os.path.join(ROOT, 'audio', v)) if f.endswith('.mp3')) for v in VOICES}
    wanted = {v: {it['key'] for it in items if it['voice'] == v} for v in VOICES}
    for v in VOICES:                                 # drop clips of texts that no longer exist
        for k in set(index[v]) - wanted[v]:
            os.remove(os.path.join(ROOT, 'audio', v, k + '.mp3'))
        index[v] = sorted(set(index[v]) & wanted[v])
    json.dump(index, open(os.path.join(ROOT, 'audio', 'index.json'), 'w'), separators=(',', ':'))
    print(f"{sum(len(x) for x in index.values())} clips, {len(failed)} failed")
    for f in failed[:20]:
        print('FAILED', f)


asyncio.run(main())
