# Lifeora: set up and run

Designed by Harinder Kaur.

## What is here

| Folder | What it holds |
|---|---|
| `app` | The app for web, Android and iPhone (Expo, React Native) |
| `server` | The server (NestJS) and the worker that sends reminders |
| `packages/shared` | Rules used by both: splitting money, sleep, scores, safety |
| `db/migrations` | The database tables and privacy rules |

The assistant and every other AI feature are not built. They wait for approval, one at a time.

## Try it on your computer

You need [Node.js 22.9 or newer](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/). In the VS Code terminal, in this folder:

```bash
npm install
docker compose up -d
npm run db:migrate
npm run dev:server
```

Leave that running. Open a second terminal:

```bash
npm run dev:app
```

Open http://localhost:8081. Sign in with any email address. Nothing is emailed: the 6-digit code is printed in the first terminal.

To see reminders and the score going down for missed tasks, open a third terminal and run `npm run dev:worker`.

## Run the tests

```bash
npm run typecheck
npm test
```

The server tests need the database to be running.

## On a real phone

Step counting, screen time and alerts need a real phone and a build made with an [Expo](https://expo.dev) account.

1. Copy `app/.env.example` to `app/.env` and put in your computer's Wi-Fi address.
2. In `app`, run `npx eas-cli@latest init`, then `npx eas-cli@latest build --profile development --platform android`.
3. An iPhone build also needs a paid Apple developer account.

The Android screen time part is in `app/modules/lifeora-usage`. It has not been compiled yet, so the first Android build is its first test.

## Before real people use it

- Copy `.env.example` to `.env` on the server and fill in every line.
- Connect a real text message or email sender in `server/src/auth.ts`. Until then, nobody can sign in on a live server. Google and Apple sign-in are not in the app yet.
- Have a medical professional check `packages/shared/src/safety.ts` (warning words and helplines) and the allergy list in `packages/shared/src/food.ts`. `SAFETY_REVIEWED` stays `false` until then.
- Have a Hindi speaker read `app/src/lib/hi.ts`.
- Write the terms and the privacy policy that the welcome screen mentions.
- Google Play asks why the app uses usage access and Health Connect. Prepare those answers.
- Open-Meteo's free weather service is for non-commercial use. A business needs a paid plan.
