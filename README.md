# PepStep

Mobile-first web app for **PepStep Guide & Research** ([pepstepguide.com](https://pepstepguide.com)).

**Put a Pep in Your Step.** *Longevity is Movement.*

Family owned · Veteran owned.

## What this app is

PepStep here is **Home + Diary + Workouts + More** only.

Peptide catalog, logbook, reminders, shop, and regimen tools are **intentionally excluded**. Those belong in a future separate app.

## Tabs

1. **Home** (default) — today overview of diary nutrition (calories left, macros, water, meal snapshot) and workouts (none / in progress / finished), plus a light 7-day movement glance from existing logs. Cards and CTAs jump into Diary or Workouts.
2. **Diary** — calorie ring, macro bars, meals, water cups, editable goals, sample foods + custom entries, plus a Daily micronutrient report with reference targets, highlighted nutrients, and balance ratios
3. **Workouts** — start / resume / finish, previous performance, browse ~200 exercises by body part, DIY or AI plan builder, video placeholders. **Treadmill** (Cardio) logs incline, speed (mph), and time with scroll wheels. Other cardio still logs minutes and calories. Strength stays sets, reps, and load.
4. **More** — account / cloud sync, delete account (when signed in), Add to Home Screen tip, brand, [privacy policy](https://pep-step-app.vercel.app/privacy), [pepstepguide.com](https://pepstepguide.com), [support@pepstepguide.com](mailto:support@pepstepguide.com), not-medical-advice disclaimer

## Offline vs cloud

**Logged out (default):** diary, goals, workouts, and plans stay in this browser via `localStorage`. You can use the whole app without an account.

**Logged in:** the same data is also written to your Supabase project. Signing in on another phone or browser profile loads (and merges) that history.

On login, PepStep unions diary days, meal items, custom foods, plans, and workout history by id. Goals keep any non-default values from either side. If this device already has data from a *different* account, it loads the newly signed-in account from the cloud instead of mixing the two.

There is **no service worker**. Offline use is the localStorage copy; sync correctness is prioritized over a cached shell that could serve stale diary data in Vite or iOS standalone.

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`).

Without env vars the app still runs in offline `localStorage` mode. Account UI in **More** will say cloud sync is not configured.

Production preview:

```bash
npm run build
npm run preview
```

Checks:

```bash
npm run check-data
npm run check-sync
npm run check-food-search
npm run check-onboarding
npm run check-micros
```

## Set up Supabase (cloud sync)

1. Create a free project at [supabase.com](https://supabase.com).
2. In the dashboard open **SQL Editor**, paste `supabase/migrations/001_pepstep_sync.sql`, and run it. That creates tables plus row-level security so each user can only read/write their own rows.
3. In the same SQL editor, paste `supabase/migrations/002_delete_account.sql` and run it. That adds `delete_own_account()`, which the signed-in user calls from **More → Delete account**. The function deletes that auth user and their PepStep rows. The app never receives the service role key. Until this script has been run, Delete account shows an error and leaves the account and on-device data in place.
4. In the same SQL editor, paste `supabase/migrations/003_onboarding.sql` and run it. That adds `profiles.onboarding` for optional starter answers (name, age range, training preferences, and lb/kg). Until it has been run, those answers stay on the device and the rest of sync still works.
5. **Authentication → Providers → Email**: enable Email. The app can create an account with a password and can also email a sign-in link. In **Authentication → Providers → Email**, confirm whether new accounts must confirm their email. Password reset emails use the same redirect URLs as sign-in, including `pepstep://auth/callback`.
6. **Authentication → URL configuration**
   - Site URL: your deployed origin (for example `https://your-app.vercel.app`)
   - Redirect URLs: that origin **and** `http://localhost:5173/**` for local Vite. For the iPhone and Android apps, also add `pepstep://auth/callback` (see below).
7. **Settings → API**: copy **Project URL** and **anon public** key into `.env.local`:

```bash
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Never put the `service_role` key in this app. The anon key is a public client key; RLS is what protects user data.

Restart `npm run dev` after changing env vars.

## Food catalog

Diary search uses a shared food list: USDA FoodData Central (public domain) and Open Food Facts (Open Database License). Open Food Facts stays in its own table. The phone does not download the whole list. It asks Supabase as you type, and a short list of common foods in the app still works with no connection. Foods you add yourself stay in your account and show up first when the name matches.

The app only uses the anon key. Loading the list is a separate step you run once on your computer.

### 1. Create the empty tables

In the Supabase dashboard, open **SQL Editor**, paste `supabase/migrations/005_food_catalog.sql`, and run it. You can do this before the downloads finish. It does not need the service role key. Running it again is safe.

### 2. Build the lists

On your computer, open Terminal, go to this project folder, and run:

```bash
node scripts/import-usda.mjs
node scripts/import-off.mjs
```

Each command downloads the official file, drops foods that are missing calories or macros, and writes a CSV under `data/catalog/`. Those CSVs are not part of the app. The USDA download includes a large branded-food file (about 450 MB). The Open Food Facts download is about 1.5 GB. Both need an internet connection and can take a while. The commands print how many foods they kept and how big the CSV is.

A run on November 30, 2026 kept:

| Source | Foods | File |
| --- | --- | --- |
| USDA Foundation Foods | 318 | |
| USDA SR Legacy | 7,691 | |
| USDA FNDDS (survey) | 5,318 | |
| USDA Branded, United States | 416,411 | `usda_foods.csv`, 175 MB for all USDA rows |
| Open Food Facts, United States | 777,789 | `off_foods.csv`, 254 MB |

That is about 1.2 million foods and about 430 MB of CSV. The database, with the search indexes, needs more room than a free Supabase database (500 MB). If the load does not fit, run `node scripts/import-usda.mjs --skip-branded` and load again. That keeps the generic USDA foods and still loads Open Food Facts for packaged foods. The October 2026 Foundation zip on the USDA site is missing the food tables, so the script uses the April 2026 Foundation file.

To try search on this computer before the Supabase load:

```bash
node scripts/preview-food-catalog.mjs
```

Leave that running, then in a second Terminal:

```bash
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=preview npm run dev
```

That preview address is only for this computer. Do not put it in `.env.local`.

### 3. Load the lists into Supabase

In Supabase, open **Project Settings → API**. Copy the **Project URL** and the **service_role** secret.

In Terminal, from the project folder, run the command below. Paste your own URL and key in place of the examples. Do not save the key in a file, and do not put it in `.env.local`.

```bash
SUPABASE_URL="https://YOUR_PROJECT.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="paste-the-service-role-key" \
node scripts/load-food-catalog.mjs
```

When it finishes, search in the app for a general food such as chicken breast or banana, and a brand such as Chobani or Cheerios. Running the load again updates the same foods instead of duplicating them.

## Test sync on two browsers

1. Browser A: open the app → **More** → enter your email and password → **Sign in**. Or tap **Email me a link**.
2. Open the mail, tap the link (it should return to the same origin). **More** should show **Synced**.
3. **Diary**: add a food and some water. Wait until the status pill reads **Synced** (or tap **Sync now**).
4. **Workouts**: start a workout or save a plan if you want those covered too.
5. Browser B (another browser, a second Chrome profile, or a private window): sign in with the **same email** and password, or with a new email link.
6. After sign-in, Diary and Workouts should show the same history.

Email links are one-time: each browser/profile needs its own email. Check spam if the message does not arrive.

## iPhone app (Xcode)

The website stays a Vite app. The `ios/` project is a Capacitor 8 shell around that same build so it can run on an iPhone with read-only Apple Health. Derek builds and signs it on a Mac. See the pull request for the full Mac checklist.

```bash
npm install
cp .env.example .env.local
# fill in the same Supabase URL and anon key used on Vercel
npm run build:ios
```

Then open `ios/App/App.xcodeproj` in Xcode (Swift Package Manager, not CocoaPods).

Bundle id in this repo is `com.pepstep.app`. Marketing version is `1.3` and the build number (`CURRENT_PROJECT_VERSION`) is `4` on both the App target and the PepStepWidgets extension. Change `appId` in `capacitor.config.json` and the bundle identifier in Xcode before the first App Store submit if you want a different id.

Magic-link sign-in inside the app returns through the custom URL scheme `pepstep://auth/callback`. In Supabase, **Authentication → URL Configuration → Redirect URLs**, add:

- `pepstep://auth/callback`
- `pepstep://**`

Leave the existing website URLs in place (`https://pep-step-app.vercel.app/**` and `http://localhost:5173/**`). The website still redirects to its own origin. Universal Links are not used: they need a paid Apple Developer account and an Associated Domains file.

Apple Health is iOS-only and read-only. Imported workouts and steps stay on the phone. They are not written into Supabase and they do not replace workouts logged in PepStep. The iOS shell registers the Health plugin on the Capacitor bridge, so tapping the More switch calls HealthKit. Until that request reaches iOS, PepStep does not appear in Settings → Health → Data Access & Devices. If the switch cannot connect, the error text stays under the switch. `NSHealthUpdateUsageDescription` is present because iOS asks for it during the Health permission request; PepStep still sends an empty write list and never saves samples.

### Lock screen

After someone finishes onboarding or signs in, PepStep asks once if they want reminders and today’s calories on the lock screen. Not now is remembered. More has a Lock screen switch to turn it on later.

On iPhone 16.1 and newer, that switch starts a Live Activity: the same calorie ring as Home, calories left, and protein left when it fits. The Dynamic Island has compact and minimal views. It updates when food, a workout, or goals change, and it ends at local midnight. Updates stay on the phone. There is no push server. iOS 15 still runs the app and skips the activity.

The widget extension target is `PepStepWidgets`, bundle id `com.pepstep.app.widgets`. Its signing is automatic and this repo does not set a development team. On a Mac, after `npm run build:ios`:

1. Open `ios/App/App.xcodeproj`.
2. Select the **PepStepWidgets** target, then Signing & Capabilities, and set the Team to the same team as the App target.
3. Confirm the App target’s Info includes `NSSupportsLiveActivities` = YES.
4. Run on an iPhone or simulator with iOS 16.1 or newer. Sign in or finish onboarding, turn the lock screen on, and log food. The ring should sit on the lock screen until midnight.

The extension will not build until that team is set locally. Do not commit the team id.

## Android app (Android Studio)

The `android/` project is a Capacitor 8 shell around the same Vite build. Application id `com.pepstep.app`, versionCode `4`, versionName `1.3`. `minSdk` is 26 (Health Connect’s floor, Android 8.0). `compileSdk` and `targetSdk` are 36, which is what Google Play requires for new apps and updates as of August 31, 2026.

```bash
npm install
cp .env.example .env.local
# fill in the same Supabase URL and anon key used on Vercel
npm run build:android
```

Open `android/` in Android Studio Otter or newer. A debug install from the IDE does not need an upload keystore.

Magic-link sign-in uses the same custom scheme as iPhone: `pepstep://auth/callback`. The Android manifest handles that URL, and the existing native auth listener finishes the Supabase PKCE exchange. In Supabase redirect URLs, `pepstep://auth/callback` covers both apps. Leave the website URLs in place.

Health Connect is the Android equivalent of Apple Health. The same `@capgo/capacitor-health` plugin reads steps and exercise sessions (walking, running, treadmill). The More switch is labelled **Health Connect** on Android and **Apple Health** on iPhone. Nothing is written. Imported sessions stay on the phone and are not copied to Supabase. Android 14 and later include Health Connect. On earlier versions the switch explains that it needs to be installed from the Play Store. The permission sheet’s privacy link opens `https://pep-step-app.vercel.app/privacy` (`health_connect_privacy_policy_url`). Reads older than about 30 days also ask for Health Connect history access, which matches the 90-day window used on iPhone. If that extra permission is declined, recent steps and sessions still load.

The app manifest keeps only the read permissions PepStep uses and strips the plugin’s unused health permissions (including heart rate, active calories, and every write permission) so the Play Console declaration stays limited to steps, exercise, and history.

On Android 13 and newer, the same lock-screen choice asks for notification permission (`POST_NOTIFICATIONS`). When it is allowed and the More switch is on, PepStep posts one quiet, ongoing notification with a progress bar and calories left. It updates when the day changes and it is removed at local midnight. The browser shows a preview of that card and does not ask the operating system.

### Upload keystore and the Play bundle

Do not commit the keystore or `android/keystore.properties`. Create an upload key once and store it somewhere you can back up. Google Play App Signing holds the app signing key; this keystore only signs what you upload.

From the repo root:

```bash
keytool -genkeypair -v \
  -keystore android/pepstep-upload.keystore \
  -alias pepstep \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
cp android/keystore.properties.example android/keystore.properties
```

Edit `android/keystore.properties` and set `storePassword` and `keyPassword`. `storeFile` is relative to the `android/` directory (`pepstep-upload.keystore` matches the command above). An absolute path works too.

The same four values can come from the environment instead of the properties file:

- `PEPSTEP_UPLOAD_STORE_FILE`
- `PEPSTEP_UPLOAD_STORE_PASSWORD`
- `PEPSTEP_UPLOAD_KEY_ALIAS`
- `PEPSTEP_UPLOAD_KEY_PASSWORD`

Then:

```bash
npm run build:android
cd android
./gradlew bundleRelease
```

The App Bundle is `android/app/build/outputs/bundle/release/app-release.aab`. `bundleRelease` stops with an error if signing is not configured. `./gradlew assembleDebug` does not need the keystore. Its APK is `android/app/build/outputs/apk/debug/app-debug.apk`.

Regenerate the launcher and splash from the iOS artwork with `npx @capacitor/assets generate --android`. Sources are in `assets/` (`icon-only.png`, `icon-foreground.png`, `icon-background.png`, `splash.png`), copied from the iOS app icon and splash.

## iPhone: Add to Home Screen

PepStep is a mobile PWA (manifest, navy `#0A2540` theme color, 180px apple-touch-icon). It is built for Safari’s viewport, including safe-area padding above the home indicator.

1. Open the deployed site in **Safari** (not Chrome, and not an in-app browser).
2. Tap the **Share** button.
3. Scroll and tap **Add to Home Screen**, then **Add**.
4. Open the PepStep icon on the Home Screen for a full-screen, branded app.

The More tab (and a first-run banner) repeats these steps in the app.

## Deploy on Vercel

This is a Vite static app. Import the GitHub repo in Vercel (or run `npx vercel`).

| Setting | Value |
| --- | --- |
| Framework | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |

Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the Vercel project environment variables, then redeploy. Also add the Vercel origin to Supabase redirect URLs.

The privacy policy is a public page at `/privacy` (https://pep-step-app.vercel.app/privacy). It loads without sign-in. `vercel.json` rewrites that path to the app so the Vite build can render it. The More tab and the sign-in form link to it. Inside the iPhone and Android apps the link opens the same page in the web view. Health Connect’s permission screen uses that URL as its privacy rationale.

## AI chat log (preview)

Home has **Tell PepStep**. The sheet keeps today's conversation. Type or speak a meal or a workout and it still logs, with Undo or a Confirm step. Ask how the day is going and the reply uses the goals, totals, water, and planned session already saved in PepStep. A check-in card on Home is computed on the device from those same numbers. The model, when it is connected, only phrases that picture.

Nutrition numbers come from the food catalog (the bundled list, then Supabase search when it is configured). The model, when it is connected, only reads the sentence into foods, amounts, and exercises. A model calorie estimate is used only when nothing in the catalog matches, and it is marked estimated.

The website preview uses the browser Web Speech API for the mic. iPhone and Android should use on-device speech (`@capacitor-community/speech-recognition`) so audio is not uploaded. The same text then goes through this parser.

Signed out, parsing stays on the device (`VITE_AI_PARSER` unset or `mock`). Signed in, the app calls the `ai-parse` Edge Function. If that function is missing or has no key, the device parser is used and the screen says so. Set `VITE_AI_PARSER=edge` only when the function must be required.

The correctness log is `supabase/migrations/007_ai_log_events.sql`. A chat reply is stored with action `chat`: the person's words in `raw_text`, and the intent plus reply in `parsed`. Paste the file into the Supabase SQL editor after review. Do not run it from the app. Until it exists, events stay on the device and the chat still works.

Deploy the function and set the secret (the key never goes in Vite):

```bash
supabase login
supabase link --project-ref akqnvwseibrhnehsojgm
supabase functions deploy ai-parse --project-ref akqnvwseibrhnehsojgm
supabase secrets set AI_PROVIDER=openai AI_API_KEY=your-key --project-ref akqnvwseibrhnehsojgm
```

`AI_PROVIDER` may be `openai` (default, `gpt-4o-mini`), `anthropic` (`claude-haiku-4-5`), or `google` (`gemini-2.5-flash`). `AI_MODEL` overrides the model. `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY` are accepted in place of `AI_API_KEY`.

The function refuses medication, peptide, and GLP-1 dosing, drug comparisons, and medical claims, and redirects to meals and movement.

```bash
npm run check-ai
```

## Stack

Vite + vanilla HTML/CSS/JS, wrapped for iPhone and Android with Capacitor 8. Navy / light-blue PepStep palette. No orange or green accents. Optional Supabase Auth (email and password, or an email sign-in link) and Postgres tables for sync. Apple Health and Health Connect are read-only and stay on device.

## Foods and exercises you add

If a food or exercise is not in the list, type its name and tap **Add “that name”** (or **Add custom** before you search). Name is enough to save. For a food you can also set the serving size (such as 1 cup or 100 g) and the calories, protein, carbs, and fat for that serving. Those numbers scale with how many servings you log. For an exercise you can pick strength or cardio, and a muscle group.

Saved items show up again in search with a small **My item** tag. Edit or delete them from that row. The new item is added to the meal, workout, or plan you were already in.

They stay on the device either way. Signed-in custom foods sync with the tables from `001_pepstep_sync.sql`. Signed-in custom exercises sync after you paste `supabase/migrations/004_custom_exercises.sql` into the Supabase SQL editor and run it. Until that script has been run, those exercises stay on the device and the rest of sync still works.
