# BolBindhaast (बोल बिनधास्त)

**तू बोल बिनधास्त, मी आहे ना!** (Speak fearlessly, I'm here!)

Impromptu English speaking practice for people who think in Marathi. It works like the table topics round at a public speaking club, with a private coach. Built for the Sarvam Year-End Hackathon, "Learn a New Skill" track.

**[Watch a live recording](https://youtu.be/u9IKm6zXi6Y)** (15 seconds): a real speech, transcribed and timed by Sarvam Saaras v4.

## How a round works

1. **Draw a topic** you haven't prepared. The coach reads it aloud.
2. **Think for 15 seconds.** Stuck? Think aloud in Marathi and see your thought in English. Recording starts only when you press the button.
3. **Speak for 1 to 2 minutes** (or a 30-second warm-up). The panel turns green, yellow, then red, like a timekeeper's lights.
4. **Hear your evaluation:** one strength, one fix, two phrases to say better, and your own speech said more clearly.
5. **See what got lost:** if you thought aloud first, a map joins each Marathi idea to the English words that carried it, and shows the ones that never arrived.
6. **See your voice:** a timeline of your speech with every pause, filler and your main point. Press it to hear that moment.
7. **See the numbers:** time, fillers, long pauses, pace and repeats, drawn into your transcript.
8. **Try the same topic again** and see take 1 against your latest take: what got better, what slipped, both transcripts and both recordings.

| Lights | Green | Yellow | Red | Stops |
|---|---|---|---|---|
| 1 to 2 minutes | 1:00 | 1:30 | 2:00 | 2:30 |
| Warm-up | 0:20 | 0:25 | 0:30 | 0:40 |

## Run it

You need Node.js 18 or newer and a Sarvam API key. There is nothing to install.

1. Copy `.env.example` to `.env` and paste your key after `SARVAM_API_KEY=`.
2. Run `node server.js`.
3. Open http://localhost:3000 and allow the microphone.

Run the tests with `npm test`.

## How it uses Sarvam

| Step | Sarvam product | Why |
|---|---|---|
| Marathi thought | Saaras v4 `codemix` and `translate` | Shows your words, and what they mean in English |
| English speech | Saaras v4 `verbatim` with word timestamps | Keeps fillers, and times each word |
| Evaluation | Sarvam 105B with structured output | Finds your main point and support, picks one fix, rewrites your speech |
| Coach's voice | Bulbul v4 Flash | Speaks the topic, the evaluation and the clearer speech |

Direct transcription takes up to 30 seconds, so a longer speech is cut at its quietest moments, sent in pieces and put back on one timeline. A 2-minute speech makes about 5 transcription requests, 1 to 3 coaching requests and up to 3 voice requests.

## Keeping the coach honest

- Fillers, pauses, pace and time are calculated in `public/metrics.js`, not guessed by a model.
- The coach must quote your exact words. A quote the app cannot find in your recording is not shown.
- "Main point after 20 seconds" comes from the word timings.
- What got lost: each idea must be found in your own thought, or it is dropped. A match that cannot be found in your speech is marked "could not check", never "lost".
- Before and after: small changes count as "same", and anything that got worse is shown.
- It is told not to add facts to your clearer speech, but check it: a model can still slip.
- It is told that Indian English is correct English. There is no accent score.
- The Marathi lines are written by hand, not generated.

"Like", "so" and "you know" are marked but not counted as fillers. A long pause is 0.7 seconds or more. The 110 to 165 words a minute range is a rule of thumb.

## Privacy

The app saves no recordings or transcripts. Takes on the current topic stay in the open page, so you can compare them, and are gone when you change topic or close it. Your audio, transcripts and the coach's text are sent to Sarvam for processing. Practice history (topics and numbers only) stays in your browser, and you can clear it.

## Usage limits

The live app runs on one Sarvam key, so use is limited each day. Limits are off on your own computer and switch on when the app is online.

| | Speeches a day |
|---|---|
| Each visitor | 6 |
| All visitors together | 100 |
| Judges, counted separately | 40 each, 100 together |

Each speech is capped at 2:40 of audio and 3 coaching requests. Think-aloud turns and voice clips have matching limits. The sample result is always free. Change the numbers with the settings in `.env.example`.

Visitors are counted by a scrambled form of their internet address, kept in memory only. People on one network can share a limit. Counts start again at midnight India time, and also when the server restarts, so also use a Sarvam key with limited credits.

## Before you deploy

On Render, create a Node web service from this repo with the start command `node server.js`, and add `SARVAM_API_KEY` and `JUDGE_CODE` as environment variables. Everything else is automatic.

Elsewhere, set `HOST=0.0.0.0`, and use HTTPS, which browsers require for the microphone. Set `PROXIES` to match your host, or all visitors may be counted as one.
