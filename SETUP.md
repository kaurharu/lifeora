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

To see which accounts are on your computer, leave Lifeora running and run `npm run accounts` in a second window. It only looks and changes nothing.

## On a real phone

Steps cannot be typed: the phone counts them, and the website shows what the phone sent. An iPhone counts by itself. Android 14 and later count by themselves through Health Connect once Lifeora is allowed to read steps. Older Android phones need another step app, such as Google Fit, connected to Health Connect.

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

1. **Neon:** make a project in Singapore. Choose Connect and copy the address that starts with `postgresql://`. This is `DATABASE_URL`.
2. **Supabase:** make a project in Singapore. Copy the project URL (`SUPABASE_URL`) and, in Settings > API Keys, a secret key (`SUPABASE_SECRET_KEY`). The server makes the private bucket itself.
3. **Secret for private details:** run `openssl rand -base64 32`. This is `SEAL_KEY`. Keep a copy in a password manager. If it is lost, health, pregnancy, children's and journal details cannot be opened again.
4. **Render:** choose New > Blueprint, pick this repository, and paste the values. For `WEB_ORIGIN` type `https://lifeora.vercel.app` for now. `OWNER_SIGN_IN` is the email you sign in with. The tables are made at the first start. When it is live, open the Render address with `/health` after it: it should say `{"ok":true}`.
5. **Vercel:** import this repository and leave the root folder as it is. Add one variable, `EXPO_PUBLIC_API_URL`, with the Render address, for example `https://lifeora-server.onrender.com`. Redeploy after changing it.
6. **Render again:** if Vercel gave another address, change `WEB_ORIGIN` to it. Otherwise the browser refuses to connect.

At most 10 people can have an account (`MAX_PEOPLE` in Render). The online database starts empty: nothing from your computer is copied.

Type these values on those websites only. Never put them in the code, on GitHub or in a chat.

## Sign-in codes by email

Lifeora can send its codes from your own Gmail, for free. Google allows about 100 emails a day. A small script in your Google account does the sending, so your Gmail password is never needed. The script can only send this one email and cannot read your mail.

1. In a browser, sign in to the Gmail account that should send the codes. Open [script.google.com](https://script.google.com) and choose **New project**.
2. Delete what is in the editor. Paste everything from `scripts/gmail-code-sender.gs` and save.
3. Next to **Run**, choose `setUp`, then press **Run**. Google asks for permission to send email as you. If it says the app is not verified, that is because you made it yourself: choose **Advanced**, then the link to continue.
4. The log at the bottom shows a line that starts with `MAIL_SCRIPT_KEY=`. Copy that line into `.env`.
5. Choose **Deploy > New deployment**, press the settings symbol next to "Select type", and pick **Web app**. Set **Execute as** to yourself and **Who has access** to **Anyone**. Press **Deploy** and copy the web app address, which ends in `/exec`. Put it in `.env` after `MAIL_SCRIPT_URL=`.
6. Run `npm run test:mail -- your@email`, with an address you can open. A test code should arrive. Check the spam folder too.

"Anyone" is needed because the Lifeora server has no Google account. Without the key, the script does nothing.

When Lifeora goes online, type the same two values in Render's settings. Keep them off GitHub and out of chats.

## Before real people use it


- Set up the sign-in codes, as described in "Sign-in codes by email". Without them, nobody can sign in on a live server. Text messages, Google sign-in and Apple sign-in are not ready yet, so people sign in with an email address.
- Have a medical professional check `packages/shared/src/safety.ts` (warning words and helplines) and the allergy list in `packages/shared/src/food.ts`. `SAFETY_REVIEWED` stays `false` until then.
- Have a Hindi speaker read `app/src/lib/hi.ts`.
- Have someone who knows privacy law read `app/src/screens/facts.tsx`, which the welcome screen links to, before you open Lifeora to the public.
- Google Play asks why the app uses usage access and Health Connect. Prepare those answers.
- Open-Meteo's free weather service is for non-commercial use. A business needs a paid plan.
