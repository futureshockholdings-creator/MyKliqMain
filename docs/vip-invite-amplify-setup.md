# AWS Amplify Setup for VIP Ticket Invite Links

To make shared `https://mykliq.app/invite/YOUR-CODE` links show the glowing **MyKliq VIP Ticket** preview card inside iMessage, WhatsApp, and SMS (and run instant server-side device routing), add one rewrite rule in AWS Amplify Console:

1. Open **AWS Amplify Console** → select your **MyKliq** app.
2. Go to **Hosting** → **Rewrites and redirects** → **Manage redirects**.
3. Click **Add rule** and place it **above** the SPA fallback (`/<*>` → `/index.html`) rule:
   - **Source address:** `/invite/<*>`
   - **Target address:** `https://api.mykliq.app/invite/<*>`
   - **Type:** `200 (Rewrite)`
4. Click **Save**.

## How it works
- When a member shares `https://mykliq.app/invite/KQ-XXXX-XXXX`, messaging apps (iMessage, WhatsApp, SMS, Discord) fetch the link preview and receive the Open Graph tags pointing to `https://mykliq.app/vip-invite-ticket.png` with the sender's name in the title.
- When a recipient taps the ticket:
  - **iPhone / iPad / Desktop:** Sees the full-screen glowing VIP Ticket reveal page and taps **Tap to Open Invite** to go straight to Signup with the invite code pre-filled.
  - **Android:** Sees the VIP Ticket with a one-tap **Copy** button for their code and a **Get MyKliq on Google Play** button.
