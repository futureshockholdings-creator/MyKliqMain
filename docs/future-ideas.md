# Future Enhancement Ideas

A parking lot for MyKliq enhancement ideas to revisit later.

---

## 1. First-Time Visitor Intro Video
- **Added:** December 10, 2026
- **Inspiration:** Frenzy's first-open intro video experience.
- **Goal:** Give brand-new visitors / first-time app downloaders a short (5–15 second) high-impact intro video that immediately sets the MyKliq vibe ("MyKliq, MyPeople, MySpace") before asking them to sign up or log in.
- **Key UX Notes to Revisit:**
  - Show only once for first-time visitors (remembered on the device via localStorage so returning users go straight into the app or login screen).
  - Include a clear Skip button and a sound toggle (browsers require muted autoplay unless tapped).
  - Keep the video lightweight and compressed, hosted cleanly via object storage / CDN so it loads fast on mobile connections without slowing down app startup.
  - Ensure it does not conflict with the mobile PWA splash screen on returning launches.

---

## 2. VIP Ticket Invite Card & Smart Invite Link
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

