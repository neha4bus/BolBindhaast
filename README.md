# BolBindhaast (बोल बिनधास्त)

**तू बोल बिनधास्त, मी आहे ना!** (Speak fearlessly, I'm here!)

**Think in Marathi. Speak clearly in English. See what got lost on the way.**

**[Try it live](https://bolbindhaast.onrender.com/)** (after a quiet spell, it can take about a minute to wake up)

**[Watch a short recording](https://youtu.be/u9IKm6zXi6Y)** (15 seconds, from an earlier design)

![Three phone screens: start, think and speak](docs/round.png)

## Why I built it

Marathi is my mother tongue. I built BolBindhaast to practise a new skill: getting my own thoughts across in spoken English.

Grammar was never the whole problem. A thought is complete in Marathi, and then half of it goes missing in English. So this coach does not hand you a sentence to repeat. It starts from your own thought, listens to your English, and shows you what did not make it.

*Built by Neha Joshi for the Sarvam Year-End Hackathon, "Learn a New Skill" track.*

## What makes it different

### It shows what got lost

Think aloud in Marathi, then speak in English. Each idea is joined to the English words that carried it. The ones that never arrived stand out.

![Four Marathi ideas, three joined to English phrases and one marked as lost](docs/what-got-lost.png)

### It shows whether you improved

The coach gives you one thing to fix. Take the same topic again and see both takes side by side. If something got worse, it says so.

![Two takes compared on eight measures, with a voice timeline for each](docs/before-and-after.png)

### It lets you see your own voice

Gold is silence, pink is a filler word, and the flag marks your main point. Press anywhere to hear that moment.

![A speech drawn as a timeline](docs/voice-timeline.png)

*The results in these pictures come from the app's built-in example, not from a real user.*

## How a round works

1. **Get a topic** you haven't prepared. मैना, the myna coach, reads it aloud.
2. **Think** for 15 seconds, or think aloud in Marathi. Six other Indian languages work too.
3. **Speak** for 30 seconds, or for 1 to 2 minutes. The screen turns green, yellow, then red, like the timing lights at a public speaking club.
4. **Hear one thing to fix**, in a warm voice with a little Marathi. Then try the same topic again.

| Lights | Green | Yellow | Red | Stops |
|---|---|---|---|---|
| 30 seconds | 0:20 | 0:25 | 0:30 | 0:40 |
| 1 to 2 minutes | 1:00 | 1:30 | 2:00 | 2:30 |

No key and no microphone? Press **See an example first**.

## How it uses Sarvam

| Step | Sarvam product | Why this one |
|---|---|---|
| Your Marathi thought | **Saaras v4**, `codemix` and `translate` | Keeps the English words people mix into Marathi, and gives the meaning in English |
| Your English speech | **Saaras v4**, `verbatim` with word timestamps | Keeps the "um"s, and times every word |
| The coaching and the idea map | **Sarvam 105B** with structured output | Matches ideas across two languages, finds your main point, picks one fix |
| The coach's voice | **Bulbul v4 Flash** | One voice for both Marathi and English |

Direct transcription takes up to 30 seconds, so a longer speech is cut at its quietest moments, sent in pieces and put back on one timeline. A 2-minute speech makes about 5 transcription requests, 1 to 3 coaching requests and up to 3 voice requests.

## Keeping the coach honest

An AI coach can sound sure and be wrong, so the app checks it:

- **It must quote you.** The coach has to use your exact words. A quote the app cannot find in your recording is not shown.
- **No guessed numbers.** Time, pace, pauses and fillers are calculated from word timings in `public/metrics.js`.
- **"Lost" has to be earned.** Each idea must be found in your own thought, or it is dropped. A match the app cannot confirm is marked "could not check", never "lost".
- **No flattery.** Small changes between takes count as "same".
- **No accent score.** The coach is told that Indian English is correct English.
- **Fixed Marathi lines.** The coach's Marathi is a short set of fixed lines, not generated on the spot.

**Known limits:** the coach is told not to add facts to the clearer version of your speech, but a model can still slip, so check it. "Like", "so" and "you know" are marked but not counted as fillers. A long pause is 0.7 seconds or more. The comfortable range of 110 to 165 words a minute is a rule of thumb.

## Run it

You need Node.js 18 or newer and a Sarvam API key. There is nothing to install.

1. Copy `.env.example` to `.env` and paste your key after `SARVAM_API_KEY=`.
2. Run `node server.js`.
3. Open http://localhost:3000 and allow the microphone.

Run the tests with `npm test`.

## Privacy

The app saves no recordings or transcripts. Takes on the current topic stay in the open page, so you can compare them, and are gone when you change topic or close it. Your audio, transcripts and the coach's text are sent to Sarvam for processing. Practice history (topics and numbers only) stays in your browser, and you can clear it.

## Usage limits

The live app runs on one Sarvam key, so use is limited each day. Limits are off on your own computer and switch on when the app is online.

| | Speeches a day |
|---|---|
| Each visitor | 6 |
| All visitors together | 100 |
| Judges, counted separately | 40 each, 100 together |

Each speech is capped at 2:40 of audio and 3 coaching requests. Think-aloud turns and voice clips have matching limits. The built-in example is always free. Change the numbers with the settings in `.env.example`.

Visitors are counted by a scrambled form of their internet address, kept in memory only. People on one network can share a limit. Counts start again at midnight India time, and also when the server restarts, so also use a Sarvam key with limited credits.

## Before you deploy

On Render, create a Node web service from this repo with the start command `node server.js`, and add `SARVAM_API_KEY` and `JUDGE_CODE` as environment variables. Everything else is automatic.

Elsewhere, set `HOST=0.0.0.0`, and use HTTPS, which browsers require for the microphone. Set `PROXIES` to match your host, or all visitors may be counted as one.
