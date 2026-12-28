# Chrome Web Store listing: Bear No Cookies 0.2.1

## Store listing tab

**Name:** Bear No Cookies - Auto-Reject Cookie Banners (comes from the zip's manifest)

**Summary** (max 132 characters, 126 used; comes from the zip's manifest):
Bear No Cookies declines cookie banners for you. It knows more than 1,730 banners and finds the reject button in 22 languages.

**Category:** Productivity → Tools (or "Privacy & Security" if offered)

**Language:** English

**Description:**

Bear No Cookies declines cookie banners for you. It presses "Reject all" or "Only necessary". If a banner has no reject button, it opens the banner's settings, switches off every optional cookie (including "legitimate interest") and saves. Sites store that choice, so the banner doesn't come back.

It never clicks Accept. If it can't find a way to say no, it leaves the banner where it is.

• Declines 1,700+ known banners, including OneTrust, Cookiebot, Didomi, Usercentrics and Sourcepoint, and reads reject buttons in 22 languages
• Also handles banners that sites build themselves, banners that show up late, and pages with two banners
• Objects to "legitimate interest" where OneTrust, InMobi or Sourcepoint's reject button leaves it on
• Shrinks the banner into a small "Cookies declined" note, or hides it completely
• Turn it off for any site with one switch
• Report a site it gets wrong in two taps

No account, no analytics, no tracking. Your settings stay in your browser. The extension downloads updated banner rules once a day and sends nothing about you. A site report leaves your browser only when you send one.

Built on DuckDuckGo's open-source autoconsent engine (MPL-2.0).

**Screenshots** (1280×800, upload in this order): `store/screenshots/1-declined.png`, `2-popup.png`, `3-off-for-a-site.png`, `4-report.png`, `5-settings.png`. Regenerate with `node store/make-screenshots.mjs` after `npm run build`.

**Small promo tile** (440×280): optional, not made yet.

## Privacy practices tab

**Single purpose:**
Bear No Cookies declines cookie consent banners on websites for the user, by choosing "reject" or switching off optional cookies, and never accepts them.

**Permission justifications:**
- `storage`: Saves the user's settings (Minimize or Hide, sites where the Bear is turned off), the count of banners declined, the current page's result for the popup, and the latest verified banner rules.
- `alarms`: Schedules one check a day for updated banner rules, so fixes reach users without a new extension release.
- `scripting`: Some consent tools can only be declined through their own JavaScript function (for example Didomi or Cookiebot's reject call). The extension runs fixed functions that ship inside the extension in the page to call that function, and to read back the saved choice so it can switch off any "legitimate interest" that is left. That choice is used on the spot and never sent anywhere. No remote code is ever run.
- Host permissions (`http://*/*`, `https://*/*`): Cookie banners appear on any website, so the content script has to run on every site to find and decline them. It reads only the banner, and sends nothing about the page anywhere unless the user sends a report.

**Remote code:** No, I am not using remote code. (Rule updates are signed JSON data; all code ships in the package.)

**Data usage** (tick these and only these):
- Website content: **Yes**, only when the user sends a report (the site's hostname, the reason they picked, their optional note, and which consent tool was found). Not sold, not used for anything but fixing that site.
- Everything else (personally identifiable info, health, financial, authentication, personal communications, location, web history, user activity): **No**.

Certify all three: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.

**Privacy policy URL:** the privacy page on the extension's landing page (to come). The policy text is ready in `store/privacy.html`.
