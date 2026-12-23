# Waypoint

Create short “Year in Travel” videos on a 3D globe. Arrange cities, choose transport for each leg, customize the animation, then export a silent 1080p MP4 at 30 fps. The editor runs in the browser with no backend or API keys.

## Run locally

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npm run build
```

Open the generated `index.html` in desktop Chrome. The file includes the editor, city search, font, base globe, and third-party notices. Rebuild it after changing the source. WebGL 2 is required. MP4 export uses WebCodecs with H.264 and holds the video in memory, so keep trips short.

## Publish on GitHub Pages

1. Push this repository to the `main` branch of a GitHub repository.
2. In **Settings → Pages → Build and deployment**, choose **GitHub Actions** as the source.
3. Open **Actions → Deploy Waypoint to GitHub Pages → Run workflow** and select `main`. Future pushes to `main` trigger deployment automatically.

The [workflow](.github/workflows/pages.yml) builds and publishes only `index.html`. The deployment job provides the site URL. See [GitHub’s Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## Edit a trip

- Double-click a city to replace it. Include a state or country in the search to narrow results, such as `San Francisco CA`.
- Hover above or below a stop and click **+** to insert a city. Both halves inherit the original transport and speed.
- Drag cities to reorder them. Shift-click selects a range. Ctrl-click or ⌘-click toggles individual items. Press Escape to clear the selection.
- Choose a transport mode between cities. Select one or more speed badges and click **Set speed** to change preview and export timing from 0.25× to 4×.
- **Customize** sets the base duration, aspect ratio, route color, units and title visibility. The default is 2.5 seconds per leg. The player speed dropdown affects preview only.
- Press Space to play or pause. Click **Export video** to download the MP4.

## Privacy and map data

The browser saves one itinerary locally. A local file and a published site have separate storage. Clearing browser data can erase the itinerary. Video encoding runs on the device. The app makes the following network requests, including when loading the example itinerary.

- **Satellite imagery** uses [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/). Requested tile coordinates reveal the area shown. The bundled Blue Marble globe is enhanced with regional imagery and local contrast from the Landsat WELD annual layer dated 2000-12-01. These archival images can differ from current roads and buildings. Incomplete layers fall back to lower resolution.
- **Car and train** send endpoint coordinates to [OSRM](https://routing.openstreetmap.de/about.html) and [BRouter](https://brouter.de/brouter/online.html), respectively. Both use [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. Routes are simplified and cached locally for up to 30 days. Train paths can include freight, light rail and subway tracks. They do not verify passenger schedules. Unavailable routes are marked as approximate. Other modes use great-circle paths.

The public routing endpoints are intended for light use. Review their usage policies before deploying for a larger audience.

## Development

- `npm test` runs offline Chrome checks for city search, selection, insertion, scrubbing, timing and video export. Install desktop Chrome first.
- `npm run test:live` checks satellite and routing services using Ann Arbor and Lansing. Results depend on network availability and current map data.
- The build uses the committed population rankings. After upgrading `cities.json`, regenerate them with `python3 scripts/population.py /path/to/cities1000.zip` using the [GeoNames archive](https://download.geonames.org/export/dump/).

## Credits

City coordinates and population rankings are adapted from [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Boundaries come from Natural Earth via world-atlas. The build embeds license notices for Inter, Lucide, Three.js, D3, TopoJSON, mp4-muxer and the bundled data packages.
