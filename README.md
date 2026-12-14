# SiteFlora

A planting planner for a property. Enter an address and SiteFlora finds the boundary, reads local climate, soil, slope, sun and existing buildings and trees, then draws a planting plan on a map: zones, plant placement and drainage features.

It is a static site (no build step, no server). Open `index.html` from any web host, such as GitHub Pages.

## Data sources (all free, no keys)

| What | Source | Notes |
|---|---|---|
| Address search | Nominatim (OpenStreetMap), Photon fallback | |
| Property boundary | LINZ NZ Primary Parcels (NZ only) | Elsewhere: drag a draft box or draw the boundary |
| Climate history, hardiness zone, frost dates | Open-Meteo historical API (ERA5), 2015–2024 | USDA zone from the mean annual extreme minimum |
| Current weather, forecast, soil temperature | Open-Meteo forecast API | |
| Elevation and slope | Open-Meteo elevation API (Copernicus 90 m DEM) | General lie of the land only |
| Soil texture, pH, organic carbon | ISRIC SoilGrids WCS (250 m) | No data in built-up areas; falls back to nearest mapped land, or your own entry |
| Buildings and mapped trees | OpenStreetMap via Overpass | Add unmapped trees and buildings in the app |
| Map imagery | Esri World Imagery, CARTO | |

Profiles and properties are stored in the browser's localStorage. Use Export/Import backup on the Profile tab to move them.

## Files

- `index.html` – layout
- `style.css` – styles
- `app.js` – data fetching, plan engine, map drawing, profiles
- `plants.js` – plant library (hardiness, sun, water, soil, upkeep, native region)

## Native apps (iOS and Android)

The `ios/` and `android/` folders are Capacitor 9 projects that wrap the same web app. Data stays on the device (localStorage mirrored into native Preferences); there are no accounts or servers.

Build steps (needs Node 24+, Android Studio for Android, a Mac with Xcode for iOS):

```
npm install
npm run sync          # copies the web app into www/ (Leaflet bundled locally) and syncs both platforms
npm run open:android  # build/run from Android Studio
npm run open:ios      # build/run from Xcode
```

The app ID is `nz.siteflora.app`. Change it in `capacitor.config.json`, `android/app/build.gradle` and the Xcode project before the first store upload if you want a different one; it can't change after publishing.

### Still to do before store submission

- App icons and splash screens: done (source in `assets/`, regenerate with `npx @capacitor/assets generate`)
- Keys or app-friendly providers for map imagery and address search (Esri imagery and public Nominatim/Overpass aren't meant for app traffic); confirm Open-Meteo's non-commercial terms cover a free app
- A contact email in `privacy.html`, then host it (GitHub Pages serves it at /privacy.html)
- Store listings: screenshots, description, App Privacy (Apple) and Data safety (Google) forms
- Google Play: new personal accounts need a 12-tester, 14-day closed test before production
- Test GPS placement, backup export (share sheet) and import on real devices
