# BolBindhaast (बोल बिनधास्त)

**तू बोल बिनधास्त, मी आहे ना!** (Speak fearlessly, I'm here!)

Think in Marathi, speak clearly in English.

A 30-second speaking coach for people whose ideas arrive in one language and have to leave in another. Built for the Sarvam Year-End Hackathon, "Learn a New Skill" track.

1. Think aloud in Marathi, as messily as you like, and see it in English.
2. Say it in English in one take.
3. Your coach tells you what worked and the one thing to fix, aloud, in English with a little Marathi warmth.
4. Hear your own answer said more clearly, then try again.
5. See your fillers, long pauses, pace and repeated words, drawn into your own transcript.

## Run it

You need Node.js 18 or newer and a Sarvam API key. There is nothing to install.

1. Copy `.env.example` to `.env` and paste your key after `SARVAM_API_KEY=`.
2. Run `npm start`.
3. Open http://localhost:3000 and allow the microphone.

Run the tests with `npm test`.

## How it uses Sarvam

| Step | Sarvam product | Why |
|---|---|---|
| Marathi thought | Saaras v4 `codemix` | Shows what you said, with English words kept in English |
| Marathi thought | Saaras v4 `translate` | Gives you the English meaning |
| English take | Saaras v4 `verbatim` with word timestamps | Keeps fillers, and times each word |
| Coaching | Sarvam 105B with structured output | Finds your main point and reason, picks one fix, rewrites your answer |
| Coach's voice | Bulbul v4 Flash | Speaks the topic, the coaching and the clearer answer |

Each thought makes two API requests. Each English take makes one transcription request, one coaching request (two if the first reply is unusable) and up to three voice requests. Repeated voice lines are cached until the server restarts.

## Keeping the coach honest

- It must quote your exact words. The app looks for each quote in your recording and ignores any it cannot find.
- "Main point after 9 seconds" comes from the word timings, not from the model.
- It is told not to add facts to your clearer answer, but check it: a model can still slip.
- The Marathi lines are written by hand, not generated.

## How the numbers work

They are calculated in `public/metrics.js`, not guessed by a language model.

- **Fillers:** um, uh, er, hmm, ah, mhanje, matlab.
- **Possible fillers:** "like", "so", "you know" and similar. Marked but not counted, because they are often normal words.
- **Long pause:** 0.7 seconds or more between two words.
- **Pace:** non-filler words divided by the time from first word to last, pauses included. The 110 to 165 range is a rule of thumb.

## Before you deploy

The server listens only on your computer by default. Set `HOST=0.0.0.0` to deploy, and use HTTPS, which browsers require for the microphone. There is no login or rate limit yet, so anyone with the link can spend your Sarvam credits.

The app saves no recordings. Your audio, transcripts and the coach's text are sent to Sarvam for processing.
