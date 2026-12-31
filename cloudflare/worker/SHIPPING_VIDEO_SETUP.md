# Ronin shipping video (Cloudflare Free)

The Telegram webhook remains on Cloudflare Workers + D1. Video rendering runs in GitHub Actions so FFmpeg does not need to run inside the Worker.

## Required one-time setup

1. In GitHub repository settings, add Actions secrets:
   - `TELEGRAM_BOT_TOKEN`: the same Telegram bot token used by the Worker.
   - `SHIPPING_AUDIO_URL` (optional): a direct HTTPS URL to an audio file you own or are licensed to use. Leave unset for a silent video.
2. Create a fine-grained GitHub token for this repository with **Actions: Read and write** permission. Store it as a Worker secret named `GITHUB_TOKEN`; never commit it.
3. Set these Worker secrets with Wrangler:
   ```sh
   npx wrangler secret put GITHUB_TOKEN
   ```
4. The bot must be an administrator in the channel and have permission to post videos.
5. Ensure the Telegram webhook subscribes to `channel_post`. The Worker's setup endpoint now includes it.

The Worker dispatches the workflow when a channel post consists exactly of `اربطني`. Telegram does not expose the human author of a channel post through Bot API, so the workflow pairs the current channel administrators randomly; it does not claim the command author is one of the participants.

## How it works

- Worker receives the channel post and calls GitHub's `workflow_dispatch` API.
- GitHub Actions fetches the current channel administrator list and public profile photos from Telegram.
- FFmpeg creates a square MP4 montage and the action sends it back to the same channel.
- Each participant appears at most once in a generated video. An odd final administrator is skipped.
- No user messages, private chats, gender labels, or personal compatibility scores are collected.
- Pairing is random for entertainment only; no romantic feelings or compatibility are inferred.

## Important

The GitHub token is required because the Worker cannot trigger repository workflows anonymously. The workflow runs only on demand. The soundtrack URL is optional; use only audio you have permission to use. A URL must allow direct HTTPS downloads without an interactive login.
