# Kokoro TTS for the station scripts (TTS_PROVIDER=kokoro, src/lib/providers/tts/kokoro.ts). Reads the text on stdin
# and writes the audio to stdout; it writes no files.
#   python kokoro-tts.py <kokoro-v1.0.onnx> <voices-v1.0.bin> <voice id>[@<speed>]
# Output is a 64 kbps mono MP3 when ffmpeg runs (KOKORO_FFMPEG, else ffmpeg on PATH), otherwise 16-bit mono WAV.
# Needs Python with kokoro-onnx (pip install kokoro-onnx soundfile).
import io
import os
import re
import subprocess
import sys
import wave

import numpy as np
from kokoro_onnx import Kokoro

LANG = "en-us"
# Words espeak reads wrong, as Kokoro phonemes.
LEXICON = {"Godwoken": "ɡˌɑːdwˈoʊkən", "Kiro": "kˈɪɹoʊ", "lofi": "lˈoʊfaɪ", "config": "kˈɑːnfɪɡ"}
SPLIT = re.compile(r"\b(" + "|".join(LEXICON) + r")\b")


def phonemes(k: Kokoro, text: str) -> str:
    out = []
    for part in SPLIT.split(text):
        if not part:
            continue
        if part in LEXICON:
            out.append(LEXICON[part])
        elif part.strip():
            lead = " " if part[0].isspace() else ""
            tail = " " if part[-1].isspace() else ""
            out.append(lead + k.tokenizer.phonemize(part.strip(), LANG).strip() + tail)
        else:
            out.append(part)
    return "".join(out)


def main() -> int:
    model, voices, voice_arg = sys.argv[1], sys.argv[2], sys.argv[3]
    voice, _, speed = voice_arg.partition("@")
    text = sys.stdin.buffer.read().decode("utf-8").strip()
    if not text:
        return 2
    k = Kokoro(model, voices)
    samples, rate = k.create(phonemes(k, text), voice=voice, speed=float(speed or 1.0), lang=LANG, is_phonemes=True, trim=False)
    loud = np.where(np.abs(samples) > 0.006)[0]
    if len(loud):
        samples = samples[max(0, loud[0] - int(0.05 * rate)) : loud[-1] + int(0.25 * rate)]
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    audio = buf.getvalue()
    ffmpeg = os.environ.get("KOKORO_FFMPEG", "ffmpeg")
    try:
        mp3 = subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "wav", "-i", "pipe:0", "-ac", "1", "-ar", "44100", "-b:a", "64k",
             "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "pipe:1"],
            input=audio, capture_output=True, check=True,
        ).stdout
        if mp3:
            audio = mp3
    except (OSError, subprocess.CalledProcessError):
        pass
    sys.stdout.buffer.write(audio)
    sys.stdout.buffer.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
