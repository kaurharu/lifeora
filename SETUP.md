# Lifeora: set up and run

Designed by Harinder Kaur.

## What is here

| Folder | What it holds |
|---|---|
| `app` | The app for web, Android and iPhone (Expo, React Native) |
| `server` | The server (NestJS). It also sends reminders |
| `packages/shared` | Rules used by both: splitting money, sleep, scores, safety |
| `db/migrations` | The database tables and privacy rules |

## Check that everything works

Run `npm run test:web`. It opens Lifeora in Google Chrome, out of sight, and uses it like a person would: it signs in, adds tasks, shares a home, chats, splits costs, writes in the journal and more. It uses made-up people in a separate database, so your own data is not touched, and it costs nothing. Pictures of anything that fails are saved in `web-test-report`.

To run only some of it, add a word: `npm run test:web -- journal`.

## The AI assistant

It is off until you turn it on. Without it, meal and workout plans come from the library and fixed rules.

1. If there is no `.env` file yet, run `cp .env.example .env`. On your own computer, only the assistant lines in it are used.
2. Make an account at [platform.openai.com](https://platform.openai.com), add US$5 of credit, and turn **auto recharge off**.
3. Make an API key there. Put it in `.env` after `OPENAI_API_KEY=`. Never put it in the code, on GitHub or in a chat.
4. Run `npm run test:ai`. It asks the real AI 100 made-up questions, and for a few recipes, plans and suggestions, and writes `ai-test-report.md`. It stops by itself if it has spent US$1.
5. When you are happy with the results, set `ASSISTANT=on` in `.env` and run `npm start`.

Until you change it, each person has 5 chat messages a day, 1 AI meal plan and 1 AI workout plan a week, 2 certificate suggestions a month, and 2 course, skill or hobby suggestions a month. Everyone together can spend US$2.50 a month. At that limit the AI rests until the next month, and the rest of Lifeora keeps working.

**Owner page:** put the email or phone number you sign in with in `.env` after `OWNER_SIGN_IN=`. Write a phone number with its country, for example `+61412345678`. Then open **More > Owner page** to change these limits for everyone or for one person, and the contact details people see when they reach a limit.

**The library:** recipes and workouts that the AI writes and a person chooses are kept for everyone, without names, unless that person keeps them private. Lifeora looks there first, which is free, and checks each one again for the next person. The library works when the AI is off. The code is in `server/src/library.controller.ts` and `server/src/plans.controller.ts`.

`ASSISTANT_SERVICE` can also be `gemini` or `claude`. A change of service asks everyone for permission again.

The assistant never gets journals or group chats. Health and money are used only if a person turns each one on.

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
