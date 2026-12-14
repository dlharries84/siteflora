# SiteFlora store submission kit

Draft listing text and form answers for the App Store and Google Play. Check every answer against the store's current forms before submitting.

## Listing

- **Name:** SiteFlora
- **Subtitle (App Store, 30 chars):** Garden planner for your land
- **Short description (Google Play, 80 chars):** Plan what to plant on your property, and when to sow and harvest it.
- **Category:** Lifestyle (secondary: Weather or Education)
- **Price:** Free, no ads, no in-app purchases
- **Keywords (App Store, 100 chars):** garden,planting,vegetable,planner,calendar,sowing,harvest,landscape,native,permaculture,orchard

### Description

SiteFlora turns your address into a planting plan and a year-round garden calendar.

Find your property and SiteFlora reads its climate, soil, slope, sun and shade, existing buildings, trees and streams. It then draws a plan on the map: vegetable beds in the sunniest spot, fruit trees, shelter, native planting, a rain garden where water collects, and planted stream edges.

The calendar works out sowing, planting-out and harvest windows from your own frost dates and temperatures, not a generic chart. Each week it tells you what to sow, what's ready to pick, and what the forecast means for your garden: frost, heat, heavy rain or a dry spell.

- Property boundaries filled in automatically in New Zealand; draw or adjust them anywhere
- Hardiness zone, frost dates, rainfall and a 7-day forecast for your exact location
- Draw your own zones: existing vegetable patch, paddock, areas to leave alone
- Large properties: paddocks, shelterbelts, wetland and stream-edge planting
- Bed-by-bed crop rotation that moves on each year
- Garden diary: log sowings and harvests, see when crops will be ready, get reminders for repeat sowings
- Fruit tree and berry care calendar
- Mark trees, troughs and wet spots where you stand with GPS
- Your data stays on your phone: no account, no ads, no tracking

## Screenshots to capture (on a real device or simulator)

1. Map with planting plan over satellite imagery (house section)
2. Calendar: This week
3. Calendar: Your year timeline
4. Large rural property with stream buffer and shelterbelt
5. Site data: climate and soil
6. Garden diary with expected harvests

Sizes: iPhone 6.9" (1320 × 2868), iPad 13" if iPad is supported, Android phone (1080 × 1920 or larger), Google Play feature graphic 1024 × 500.

## Apple App Privacy (suggested answers)

SiteFlora has no server. Addresses and map coordinates go from the device straight to third-party services (weather, soil, map and address lookup) to answer each request.

- Data used to track you: **None**
- Conservative declaration: **Precise Location**, used for **App Functionality**, **not linked** to identity, **not used for tracking**. This covers coordinates sent to the weather, soil and map services. Apple may accept "Data Not Collected" for real-time requests that aren't stored, but declaring location is the safer reading.

## Google Play Data safety (suggested answers)

- Data collected: **Location (approximate and precise)**, for **App functionality**, processed to answer requests, **not shared** for advertising, **optional** (the user can type an address instead of using GPS)
- Data encrypted in transit: **Yes** (all requests use HTTPS)
- Users can request deletion: data lives only on the device; deleting a profile or the app removes it
- Privacy policy URL: https://dlharries84.github.io/siteflora/privacy.html (add a contact email first)

## Content rating

No user-generated content shared with others, no violence, no gambling. Expected rating: 4+ (Apple), Everyone (IARC).

## Before submitting

- [ ] Contact email in `privacy.html`
- [ ] Map imagery and address search providers that permit app use (see README)
- [ ] Confirm Open-Meteo's terms cover a free, ad-free app (or take their API plan)
- [ ] App ID `nz.siteflora.app` is final
- [ ] Apple Developer Program (US$99/year) and Google Play Console (US$25 once) accounts
- [ ] Google Play closed test: 12 testers for 14 days (new personal accounts)
- [ ] Build and test on a real iPhone and Android phone: GPS placement, backup export, offline start
