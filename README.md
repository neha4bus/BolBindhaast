# BolBindhaast (बोल बिनधास्त)

**तू बोल बिनधास्त, मी आहे ना!** (Speak fearlessly, I'm here!)

Think in Marathi, speak clearly in English.

A 30-second speaking coach for people whose ideas arrive in one language and have to leave in another. Built for the Sarvam Year-End Hackathon, "Learn a New Skill" track.

1. Think aloud in Marathi, as messily as you like, and see it in English.
2. Say it in English in one take.
3. See your fillers, long pauses, pace and repeated words, drawn into your own transcript.

## Run it

You need Node.js 18 or newer and a Sarvam API key. There is nothing to install.

1. Copy `.env.example` to `.env` and paste your key after `SARVAM_API_KEY=`.
2. Run `npm start`.
3. Open http://localhost:3000 and allow the microphone.

Run the tests with `npm test`.

## How it uses Sarvam

| Step | Saaras v4 mode | Why |
|---|---|---|
| Marathi thought | `codemix` | Shows what you said, with English words kept in English |
| Marathi thought | `translate` | Gives you the English meaning |
| English take | `verbatim` with word timestamps | Keeps fillers, and times each word |

Each thought makes two API requests; each English take makes one.

## How the numbers work

They are calculated in `public/metrics.js`, not guessed by a language model.

- **Fillers:** um, uh, er, hmm, ah, mhanje, matlab.
- **Possible fillers:** "like", "so", "you know" and similar. Marked but not counted, because they are often normal words.
- **Long pause:** 0.7 seconds or more between two words.
- **Pace:** non-filler words divided by the time from first word to last, pauses included. The 110 to 165 range is a rule of thumb.

## Before you deploy

The server listens only on your computer by default. Set `HOST=0.0.0.0` to deploy, and use HTTPS, which browsers require for the microphone. There is no login or rate limit yet, so anyone with the link can spend your Sarvam credits.

The app stores no recordings. Audio is sent to Sarvam for transcription.
