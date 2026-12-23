# Tube

A personal YouTube-only browser for iPhone.

## Status
Not yet compiled for iOS or run on a phone. The page logic passes tests against a
simulated player, the JavaScript bundles for iOS, and the iOS project generates.

| Feature | In this version |
|---|---|
| 144p on mobile data, 1080p on Wi-Fi, saved between launches | Yes, needs testing |
| One-off quality for a single video | Yes, needs testing |
| Stall detection and recovery | Yes, needs testing |
| Picture-in-picture | Automatic on app background and manual button, needs testing |
| Floating controls with background macro | Implemented; app-home minimizing remains iOS-controlled |
| Background / lock-screen audio | Uses iOS PiP/audio fallback and keep-playing recovery; native lock-screen controls are not implemented |
| Ad overlay filtering | Limited: hides player overlay chrome, not served video ads |

## Install from Windows
1. Create a GitHub account and a new repository. Publish this whole folder to it with
   GitHub Desktop (this keeps the hidden `.github` folder).
2. On GitHub: **Actions → Build iPhone app → Run workflow → Release**.
3. When it finishes, download the `Tube-Release` artifact and unzip it to get `Tube.ipa`.
4. Install Sideloadly, connect the iPhone by cable, drop `Tube.ipa` onto it and sign in
   with your Apple ID (a separate one is sensible for sideloading tools).
5. On the iPhone, allow the developer profile (Settings → General → VPN & Device
   Management) and turn on Developer Mode (Settings → Privacy & Security).

A free Apple ID install expires after 7 days; install the same IPA again to renew it.
A public repository gets free build minutes. A private one has a limited monthly
allowance, and Mac builds use it up quickly.

## Developing
Build once with **Debug**, install it, then on your PC run `npm ci` and `npm start` and
connect from the app (same Wi-Fi). JavaScript changes reload without a new build.
`npm test` runs the logic tests.

## Test on your iPhone, in this order
Use a long, non-music video that offers 1080p.

1. **Browsing:** accept the consent screen, search, play, go back.
2. **Wi-Fi quality:** open the quality button. "Playing" should show 1080p, or the highest
   the mobile site offers, with its pixel size.
3. **Mobile quality:** turn Wi-Fi off and open a new video. It should show 144p.
4. **Switching:** change network mid-video. Quality should follow within a few seconds.
5. **One-off choice:** pick 360p, then open another video. It should be back on the default.
6. **Persistence:** change a default, close the app fully, reopen.
7. **Recovery:** switch to a very weak signal. Expect "Buffering…", then recovery or "Retry".
8. **PiP:** press PiP or swipe to the Home Screen while a video is playing. The app should
   enter PiP automatically; if iOS refuses the automatic transition, use the PiP button or
   the full-screen player control. Lock the screen and confirm playback continues.

If step 2 or 3 fails, stop there and report what the quality button shows.

## Limits
- Quality control uses undocumented player functions. YouTube can break it at any time.
- The first second or two of a video may load above the target.
- On mobile data, if a higher quality keeps playing for 8 seconds, the app pauses once
  and asks before continuing.
- Previews that autoplay in feeds are not controlled. Turn off "Playback in feeds" in
  YouTube's settings on mobile data.
- 144p limits video data only; audio still downloads.
- Hotspots and unclear connections are treated as mobile data.
- Google may refuse sign-in inside the app.
