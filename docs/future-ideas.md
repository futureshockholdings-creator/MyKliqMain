# Future Enhancement Ideas

A parking lot for MyKliq enhancement ideas to revisit later.

---

## 1. First-Time Visitor Intro Video *(Implemented — December 27, 2026; confirmed working by the owner)*
- **As built:** Plays once per device (remembered locally, not by IP) for signed-out visitors on the main page: Google Play app, iPhone, iPad and desktop. Android browsers and signed-in members never see it.
- **Added:** December 10, 2026
- **Inspiration:** Frenzy's first-open intro video experience.
- **Goal:** Give brand-new visitors / first-time app downloaders a short (5–15 second) high-impact intro video that immediately sets the MyKliq vibe ("MyKliq, MyPeople, MySpace") before asking them to sign up or log in.
- **Key UX Notes to Revisit:**
  - Show only once for first-time visitors (remembered on the device via localStorage so returning users go straight into the app or login screen).
  - Include a clear Skip button and a sound toggle (browsers require muted autoplay unless tapped).
  - Keep the video lightweight and compressed, hosted cleanly via object storage / CDN so it loads fast on mobile connections without slowing down app startup.
  - Ensure it does not conflict with the mobile PWA splash screen on returning launches.

---

## 2. VIP Ticket Invite Card & Smart Invite Link *(Implemented — December 11, 2026)*
- **Added:** December 10, 2026
- **Inspiration:** Frenzy-style glowing VIP ticket ("YOU'RE INVITED / INVITE ONLY / ADMIT ONE / tap to open") — visual reference saved at `attached_assets/IMG_2469_1796958382250.jpeg`.
- **Goal:** Upgrade the copy/share invite flow so that when a member sends their invite in iMessage, WhatsApp, SMS, or other messaging apps, it appears as a rich, tappable MyKliq VIP ticket card with their invite message/code, and tapping it automatically routes the recipient based on their device.
- **Key UX & Technical Notes to Revisit:**
  - Include a personal invite URL (e.g., `https://mykliq.app/invite/KQ-XXXX-XXXX`) in the copied/shared invite message so messaging apps automatically render a rich link preview (`og:image`, `og:title`, `og:description`) as a tappable ticket card.
  - Add a mobile-friendly Share button (native Web Share API) alongside Copy.
  - Detect the **recipient's** device when they tap the link:
    - Android → Google Play Store (`https://play.google.com/store/apps/details?id=com.mykliq`)
    - iOS → `mykliq.app` (or Apple App Store once approved), pre-filling the invite code on signup
    - Desktop → `mykliq.app/signup?inviteCode=...` with the code pre-filled
  - Two options for the ticket graphic: a single branded MyKliq ticket image (simpler), or dynamically generated ticket images with the sender's name and invite code stamped directly on the ticket.
  - Requires one AWS Amplify rewrite rule for `/invite/*` pointing to the Replit backend so messaging app link crawlers receive the Open Graph preview tags and recipients get instant server-side device routing.

---

## 3. In-App Photo Editor (Filters, Stylized Text & Emojis on Pictures) *(Implemented — December 11, 2026)*
- **Added:** December 10, 2026
- **Inspiration:** TikTok / Instagram-style bold outlined text, background highlight behind text, and emoji overlays on photos — visual reference saved at `attached_assets/IMG_2470_1796960095911.jpeg`.
- **Goal:** Let users customize pictures right inside MyKliq before posting (filters, styled text overlays, emojis/stickers) without needing a separate editing app.
- **Key UX & Technical Notes to Revisit:**
  - Opens as a lightweight optional "Edit Photo" step right after picking or taking a picture (before upload), keeping the one-tap flow fast for users who just want to post as-is.
  - **Filters:** One-tap color/mood presets (e.g., Warm, Cool, Vintage, B&W, Vivid, High Contrast) plus basic brightness/contrast tweaks.
  - **Text Overlays:** Multiple font styles, text colors, bold outline/drop-shadow styles, and optional solid/brush highlight background behind text (matching the attached reference). Drag to reposition, pinch or slider to resize/rotate.
  - **Emojis / Stickers:** Pick emojis from the organized emoji picker and place/resize/rotate them anywhere on the photo.
  - **Client-side Canvas export:** Flattens the photo + edits into a single standard JPEG/PNG on the user's device right before uploading through the existing media upload pipeline — no extra server processing cost, and the finished image displays identically everywhere (Headlines, Stories, Scrapbook).
  - Keep touch controls simple and thumb-friendly for mobile, with an Undo / Reset option and clear visibility in front of navigation popups.

---

## 4. Match the iPhone TestFlight Splash Screen *(Implemented — December 27, 2026)*
- **Added:** December 24, 2026
- **Problem:** The TestFlight app (PWABuilder wrapper) shows a generic blue screen with the app icon and a loading bar, not MyKliq's normal splash screen seen from Save to Home Screen.
- **Status:** Implemented and confirmed working on TestFlight by the owner (December 27, 2026). Changed Xcode files are kept in exports/ios-splash-fix.
- **Cause (from the Xcode files):** The wrapper keeps the page hidden until it fully loads and paints the blue theme color behind its own icon and loading bar.
- **Goal:** iPhone app users see only the normal MyKliq splash.
- **Notes to Revisit:**
  - Remove the wrapper's loading screen as soon as the page starts to appear.
  - Make the native launch screen the same dark background as the splash, with no loading bar.
  - Files needed from the Xcode project: ViewController.swift, Main.storyboard, LaunchScreen.storyboard, Settings.swift.
  - Needs a new TestFlight upload. Syncing to GitHub or republishing on Replit will not change it.

---

## 5. Native Apple Push Notifications (APNs) in the iPhone TestFlight App
- **Status (December 27, 2026):** Code written (Xcode files in exports/ios-push plus website and server changes). Awaiting Firebase and Apple key setup, publishing and a real iPhone test.
- **Added:** December 24, 2026
- **Goal:** The iPhone app (PWABuilder wrapper) receives native push alerts under the MyKliq name and icon, without rebuilding MyKliq as a fully native app.
- **Why it's needed:** The current web push works for Save to Home Screen, but not inside the wrapper.
- **Notes to Revisit:**
  - The wrapper asks for permission and passes its device token to mykliq.app, which saves it to the signed-in member. PWABuilder's iOS package normally includes a Firebase starting point (not yet confirmed in our Xcode files).
  - Apple Developer account: turn on Push Notifications and create an APNs key.
  - Firebase: add the iOS app, upload the APNs key, and add GoogleService-Info.plist to the Xcode project.
  - MyKliq code: save and send to iPhone app tokens separately. The server currently treats iPhone tokens as web push.
  - Leave Home Screen and Android notifications as they are.
  - Files needed from the Xcode project: ViewController.swift, AppDelegate.swift and the other Swift files.
  - Needs a new TestFlight upload and a test on a real iPhone.


