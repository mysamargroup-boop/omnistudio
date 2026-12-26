# Google OAuth verification video: OmniStudio

What Google checks (support.google.com/cloud/answer/13464321): the full flow of the same app, its name and
branding, the complete consent screen **in English** showing exactly the requested scopes, and the app using each
sensitive scope. Scopes in the video: `youtube.upload` and `youtube.readonly`. Sign in with Google (openid, email,
profile) and `drive.file` are non-sensitive, so Drive does not need to be shown.

## Before recording

1. Google Cloud console, **Data access**: keep only openid, email, profile, `drive.file` (non-sensitive) and
   `youtube.upload`, `youtube.readonly` (sensitive). Delete `drive.appdata`, `docs`, `youtube` and `drive`. Save.
2. **Branding**: app name "OmniStudio", logo, home page `https://vid.flairloop.com/about`, privacy
   `https://vid.flairloop.com/privacy`, terms `https://vid.flairloop.com/terms`, authorised domain `flairloop.com`
   (verified in Google Search Console), support email.
3. **Audience**: user type External, status Testing, your own Google account added under Test users.
4. Google account language: English (the consent screen follows it; there is also a language menu at its bottom left).
5. A YouTube channel on that account and a short MP4 (10 to 20 seconds) on the computer.
6. Record at 1920x1080 with the Snipping Tool (Record) or Xbox Game Bar (Win + Alt + R). One file per clip below.
   Close other tabs and notifications. Speak slowly, or record silent and we add captions while editing.

## Clips

| # | Do this | Say (English) |
|---|---|---|
| 1 | Open `https://vid.flairloop.com/about`. Scroll slowly to "How Google data is used". Click Privacy policy, scroll to section 5 and the YouTube paragraph. Open Terms, section 5. | "This is OmniStudio by Flairloop, a tool to publish posts to your own social accounts. This page explains how Google data is used, and links our privacy policy and terms." |
| 2 | Go to `https://vid.flairloop.com/login`, click **Continue with Google**. On Google's page click the address bar so the full URL with `client_id=` is visible for 3 seconds. Pick the account and continue. | "Users sign in with Google. We only read their name and email address to identify the account." |
| 3 | Social Hub, Accounts, **Connect YouTube**. On the consent screen: show the address bar (`client_id` and `scope`), then show the app name and **both YouTube permissions**, then click Allow (tick the boxes if Google shows them). Show the channel now listed as connected. | "To publish videos, the user connects their YouTube channel. OmniStudio asks for two permissions: upload videos, and read the channel's videos and statistics." |
| 4 | Social Hub, new post: choose the MP4, write a title and description, tick the YouTube channel, **Publish now**. Wait for "published". Open YouTube Studio in a new tab and show the same video with the same title. | "youtube.upload is used only to upload the video the user chose, with the title and description they wrote. Here it is on the channel." |
| 5 | Open **Analytics**, choose the YouTube channel, press Analyse. Scroll the charts and the list of videos. | "youtube.readonly is used only to show the user their own channel's videos and statistics, to plan the next post." |
| 6 | Social Hub, Accounts: **Disconnect** the YouTube channel. Open `https://myaccount.google.com/permissions` and show OmniStudio is no longer listed. | "Users can disconnect at any time. OmniStudio revokes the Google login and deletes the stored tokens. Data is never sold, used for ads or used to train AI models." |

## After recording

Send the clip files. They get joined in order with a short title card per clip and English captions, as one MP4.
Upload it to YouTube as **Unlisted** and paste the link in the verification form, with one line per scope:

- `youtube.upload`: "Upload the video a user chooses to their own channel, with their title and description."
- `youtube.readonly`: "Show the user their own channel's videos and statistics in the Analytics page."
