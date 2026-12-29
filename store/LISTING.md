# Google Play page for Shqipe

Copy these into Play Console. Pictures are in this folder; `node tools/store-images.mjs` makes them again from the real app.

## Name and text

**App name** (max 30)

    Shqipe: Learn Albanian

**Short description** (max 80)

    Albanian from zero to A2: clear rules, short lessons, speaking. No ads.

**Full description** (max 4000)

    Learn Albanian on a road trip through Albania and Kosovo.

    Shqipe takes you from your first "Mirëdita!" to everyday conversations, one real place at a time: from Tiranë to Prizren, up to Theth and down to the beach of Ksamil.

    SMALL STEPS
    Learn a few words, try them. Read one short piece of the rule with examples, try it. That is how every lesson goes.

    MISTAKES ARE EXPLAINED
    A wrong answer tells you why, and comes back at the end of the lesson. There are no hearts to lose.

    WHAT IS INSIDE
    • 12 places, 48 lessons and more than 650 exercises, level A1 to A2
    • Listening in every lesson, with a slow button for sentences
    • Speaking: read a sentence out loud and see which words were understood
    • 12 short stories with questions
    • Verb trainer for present, past and future
    • Smart practice that brings words back before you forget them, each time in another way
    • Grammar book, word list, phrasebook and all 36 letters of the alphabet
    • Tap a word in a sentence to hear it and see what it means
    • Other correct word orders are accepted too
    • Streak and a daily reminder, only if you want them

    PRIVATE AND CALM
    No account, no ads, no tracking and nothing to buy. Your progress stays on your phone.

    WORKS WITHOUT INTERNET
    Lessons and voices are inside the app. Only the speaking check uses the speech service of your phone, which may need a connection. You can skip or switch off speaking.

    Shqipe teaches standard Albanian, with notes where people in Kosovo say it differently. The voices are made by a computer.

    Të mirëpresim! Welcome!

**What's new** (first version)

    The first version of Shqipe: 12 places, 48 lessons, speaking, stories and a verb trainer.

## Settings

| Question | Answer |
|---|---|
| Default language | English (United States) |
| App or game | App |
| Free or paid | Free (cannot be changed to paid later) |
| Category | Education |
| Contact email | Your choice. It is shown publicly, so a separate address is a good idea |
| Website | https://shuji1310.github.io/shqipe/ |
| Privacy policy | https://shuji1310.github.io/shqipe/privacy.html |

## Pictures

- Icon: `icon.png`
- Feature graphic: `banner.png`
- Phone screenshots: `1-journey.png` to `8-verbs.png`, in that order

## App content questions

Read them before you send them in: you sign these answers, not me.

- **Ads:** No.
- **Sign-in details:** everything works without signing in.
- **Target audience:** 13-15, 16-17 and 18+. Not under 13: that adds the extra rules for children's apps.
- **Advertising ID:** No.
- **News, health, financial, government app:** No to all.
- **Content rating:** choose the reference, news or education type. No violence, sex, swearing, gambling, chat between users, location sharing or purchases. If it asks about alcohol: yes, mentioned only (lessons have sentences like "A beer, please").
- **Data safety:** "Does your app collect or share any of the required user data types?" No.
  - Why: the app has no internet permission and sends nothing itself.
  - The one point to know: in a speaking exercise, after you tap the microphone, the phone's own speech service (usually Google's) listens. Google's help page does not say how to count that. My reading is that it is the user's own action and not collection by Shqipe. The privacy page says openly how it works.

## Order of work

1. Developer account: personal, Belgian payments profile, pay the fee, identity check.
2. Create the app with the name above. Keep "Play App Signing" on (the standard).
3. Fill in the store page and the app content questions.
4. Testing > Closed testing: upload `shqipe-<version>.aab` from the GitHub run "Store build", add the testers' email addresses, send it for review.
5. Send testers the link that Google gives. At least 12 must stay opted in for 14 days in a row.
6. Dashboard > Apply for production. Google asks what testers said and what you changed, so write that down during the test.

**Do not upload a version with the old voices.** Wait for the version with Aoede and Charon.

## Message for testers

    Hi! I made an app to learn Albanian, and Google wants at least 12 people to test it for 14 days before it can go public. Could you help?
    1. Send me the email address you use for Google Play on your Android phone.
    2. I send you a link. Tap "Become a tester" and install the app.
    3. Keep it installed for at least 14 days and open it now and then. Tell me what is unclear or broken.
    It is free and has no ads. Faleminderit!
