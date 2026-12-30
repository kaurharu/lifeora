# Lifeora: set up and run

Designed by Harinder Kaur.

## What is here

| Folder | What it holds |
|---|---|
| `app` | The app for web, Android and iPhone (Expo, React Native) |
| `server` | The server (NestJS). It also sends reminders |
| `packages/shared` | Rules used by both: splitting money, sleep, scores, safety |
| `db/migrations` | The database tables and privacy rules |

The assistant and every other AI feature are not built. They wait for approval, one at a time.

## Try it on your computer

You need [Node.js 22.9 or newer](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/). In the VS Code terminal, in this folder:

```bash
npm start
```

That one command starts the database, the server and the app, and opens Lifeora in your browser on a Mac. It asks no questions. It installs what is new, stops older copies of Lifeora that are still running, and takes another port if one is in use.

Sign in with any phone number or email address. Nothing is sent: the 6-digit code appears in the same terminal. To stop Lifeora, press Ctrl and C there.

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

## Put it online: Vercel, Render, Neon and Supabase

| Part | Where | What it holds |
|---|---|---|
| Web app | Vercel | The screens |
| Server and reminders | Render | The code that checks who may see what |
| Database | Neon | Accounts, plans, money. Health, pregnancy, children's and journal details are encrypted first |
| Photos and files | Supabase | Journal pictures (encrypted first) and receipts, in one private bucket |

Render has no Australian region, so put all three in **Singapore**. The server asks the database several questions for each screen, and they should be close together. A region cannot be changed later.

1. **Neon:** make a project in Singapore. Choose Connect, turn connection pooling off, and copy the address. This is `DATABASE_URL`.
2. **Supabase:** make a project in Singapore. Copy the project URL (`SUPABASE_URL`) and, in Settings > API Keys, a secret key (`SUPABASE_SECRET_KEY`). The server makes the private bucket itself.
3. **Secret for private details:** run `openssl rand -base64 32`. This is `SEAL_KEY`. Keep a copy in a password manager. If it is lost, health, pregnancy, children's and journal details cannot be opened again.
4. **Render:** choose New > Blueprint, pick this repository, and paste the values. For `WEB_ORIGIN` use the Vercel address, for example `https://lifeora.vercel.app`, with no slash at the end. The tables are made at the first start.
5. **Vercel:** import this repository and leave the root folder as it is. Add one variable, `EXPO_PUBLIC_API_URL`, with the Render address, for example `https://lifeora-server.onrender.com`. Redeploy after changing it.

Type these values on those websites only. Never put them in the code, on GitHub or in a chat.

## Before real people use it


- Connect a real text message or email sender in `server/src/auth.ts`. Until then, nobody can sign in on a live server. Google and Apple sign-in are not in the app yet.
- Have a medical professional check `packages/shared/src/safety.ts` (warning words and helplines) and the allergy list in `packages/shared/src/food.ts`. `SAFETY_REVIEWED` stays `false` until then.
- Have a Hindi speaker read `app/src/lib/hi.ts`.
- Write the terms and the privacy policy that the welcome screen mentions.
- Google Play asks why the app uses usage access and Health Connect. Prepare those answers.
- Open-Meteo's free weather service is for non-commercial use. A business needs a paid plan.
