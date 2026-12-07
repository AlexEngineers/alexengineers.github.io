# Higgsfield for iOS

A native SwiftUI shell around [higgsfield.ai](https://higgsfield.ai), the iPhone
and iPad counterpart of the Pake-built Mac app. It is a personal wrapper around
the website, not an official Higgsfield app.

## Run it on your iPhone

You need a Mac with Xcode 16 or later.

1. Open `higgsfield-ios/Higgsfield.xcodeproj` in Xcode.
2. Click the **Higgsfield** target, open **Signing & Capabilities**, and pick your
   **Team**. A free Apple ID works.
3. If Xcode says the bundle ID is taken, change **Bundle Identifier** to
   something unique, such as `com.yourname.higgsfield`.
4. On the iPhone, turn on **Settings > Privacy & Security > Developer Mode**
   (the iPhone restarts).
5. Plug the iPhone in, choose it as the run destination, and press **Run** (⌘R).
6. The first time, trust your certificate on the iPhone in
   **Settings > General > VPN & Device Management**.

With a free Apple ID the app stops opening after 7 days; press Run again to
renew it. A paid developer account lasts a year and can use TestFlight.

## What it does beyond a plain web view

- Full screen, dark, no browser bars, no white flash while loading.
- Stays signed in between launches and reopens the last page you were on.
- Swipe from the edge to go back or forward; pull down to reload.
- Sign-in pop-ups (Google, Apple, Discord and others) open in a sheet so the
  login finishes inside the app.
- Downloads open the iOS share sheet: Save Image, Save Video, Save to Files, AirDrop.
- Long-press a recent chat to delete it: a native iOS prompt asks first, then
  the app runs Higgsfield's own delete for you.
- Long-press an image to save it to Photos.
- Uploads can use the camera, the photo library or Files.
- Links to other websites open in a Safari sheet instead of replacing the app.
- iPad gets the desktop site, multitasking, and keyboard shortcuts:
  ⌘R reload, ⌘[ back, ⌘] forward, ⇧⌘H home.
- An offline screen with Try Again and Go to Home Page buttons.

## Customize

- **Site:** `homeURL` and `appDomains` in `Higgsfield/AppConfig.swift`.
- **Icon:** replace `Higgsfield/Assets.xcassets/AppIcon.appiconset/AppIcon.png`
  with any 1024×1024 PNG.
- **Name on the Home Screen:** `INFOPLIST_KEY_CFBundleDisplayName` in the target's
  build settings.

## Known limits

- Long-press delete reads Higgsfield's page layout, which can change. If a
  long-press does nothing, or the app says it couldn't delete, adjust
  `isChatLink` or `findMenuButton` in `Higgsfield/ChatTools.swift`. Debug builds
  can be inspected from Safari on a Mac: Develop menu, then your iPhone.

- Google sometimes blocks sign-in inside apps. The app identifies itself as
  Safari to avoid this, but if Google still refuses, sign in with email or Apple.
- The project was written without a Mac, so it has not been compiled yet.
  If Xcode reports an error, send it over and it can be fixed quickly.
- If `Higgsfield.xcodeproj` will not open, regenerate it with XcodeGen:
  `brew install xcodegen && xcodegen generate` in this folder.
