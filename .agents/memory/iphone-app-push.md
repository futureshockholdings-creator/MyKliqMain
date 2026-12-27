---
name: iPhone app native push
description: The PWABuilder iPhone wrapper uses its own push bridge and token platform, separate from Home Screen web push.
---
- Device token platform `ios-app` means native APNs through Firebase. Platform `ios` means Home Screen web push; keep the two apart.
- The website detects a push-capable wrapper by its `app-badge` message handler, so older app builds are unaffected.

**Why:** WKWebView has no browser Notification or Badging API, and the owner asked to leave Home Screen and Android alerts as they are.
**How to apply:** Wrapper changes need a new TestFlight build; website and server changes need publishing. Swift cannot be compiled here.

A crash on launch with an invalid Firebase API key error means the wrapper is still using a placeholder GoogleService-Info.plist. Replace it with the file downloaded for the iOS app.

A registered `ios-app` token does not prove delivery: an invalid APNs credential in Firebase fails every send. The owner's Home Screen app once delivered the test alert, which was mistaken for the iPhone app working; test with the Home Screen app removed. Broadcast records can show failures without logging which token failed.
The cause of the invalid APNs credential was a Firebase iOS app registered with a different Bundle Identifier from the Xcode project. Compare the two identifiers before suspecting the key.
