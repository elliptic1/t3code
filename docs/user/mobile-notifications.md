# Mobile notifications

Get push alerts, Live Activities, and home-screen widgets on iOS and Android when agents finish, fail, or need your approval or input.

## Prerequisites

- Sign in to **T3 Connect** on both your phone and host machine (direct/Tailscale connections alone do not deliver background push notifications).
- Enable **Publish agent activity** in **Settings → Sharing & access** on the host.
- Enable **Device Notifications** in **Settings → Notifications** on mobile (Android requires Android 7.0+ and Google Play services).

## Live updates and widgets

- **Live progress**: Enable **Live Activity Updates** (iOS), **Agent Live Updates** (Android 16+, check **Live Update Settings** if missing), or **Ongoing Agent Activity** (older Android). Finished results stay visible for up to 15 minutes.
- **Silent live updates (Android 8+)**: Keep **Ongoing agent activity** on and disable **Agent alerts** in Android system notification settings.
- **iOS widget**: Add the **Agent Activity** widget to your Home Screen or Lock Screen (refreshes when you open T3; marks unfinished work stale after 10 minutes).

Android notifications require Android 7.0 or newer and Google Play services. Android 16 and newer can promote ongoing activity to a Live Update, subject to system settings and device support. Other devices show a regular ongoing notification. If Live Updates don't appear on Android 16 or newer, check **Live Update Settings** in T3 Code's **Settings → Notifications**. Android 7's battery-saving modes can delay removal of expired cards.
On Android, **Running thread usage** is a separate, quiet ongoing notification while threads are active. Expand it to see each running provider's allowance remaining, recent consumption in percentage points per hour, and an estimated exhaustion time. Estimates use up to 15 minutes of observed usage, need at least a minute of samples, and pause when readings are stale or the connection drops. Quota resets restart measurement. This monitor uses your existing paired connections, including direct and Tailscale connections, and keeps them alive until work finishes; it does not require T3 Connect. Allow notifications when prompted, or control its channel in Android Settings.

On Android, connected threads also show a **Thread input requests** notification when they need an answer or approval, including while the app is open. Expand it to reply to a single question, select a choice, approve once, or decline. Questions with multiple parts or multiple selections open in the thread instead. Tapping the notification opens the correct thread. Responses use your existing paired connection and are checked against the current request; if sending fails, the notification stays available for retry. Control this channel separately in Android Settings.

Android push notifications require Android 7.0 or newer and Google Play services. Android 16 and newer can promote ongoing agent activity to a Live Update, subject to system settings and device support. Other devices show a regular ongoing notification. Android 7's battery-saving modes can delay removal of expired cards.

## Notes

- Ordinary alerts are muted while the mobile app is in the foreground, though viewing a thread on another device does not silence your phone.
- Force-stopping T3 Code in Android system Settings pauses push delivery until you reopen the app.
