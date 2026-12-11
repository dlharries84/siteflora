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
