# Local Business Finder (sample)

This is a small responsive frontend demo that shows how to search local businesses (salons, cafes, beauty shops) from a local JSON file and display open businesses on a Google Map.

Files added:

- `index.html` — main page with search and map
- `styles.css` — responsive styling
- `app.js` — fetches `businesses.json`, filters by search/category, shows only open businesses, updates Google Maps markers
- `businesses.json` — dummy dataset with lat/lng and `open` flags

How to run

1. Replace `YOUR_API_KEY` in `index.html` with your Google Maps JavaScript API key.
2. Serve the folder over HTTP(S). You can use a simple Python server from the `shop_finder` directory:

```bash
# from workspace root
cd shop_finder
python3 -m http.server 8000
```

3. Open http://localhost:8000 in your browser.

Notes

- The dataset is local (`businesses.json`) and contains `lat`, `lng`, and `open` fields. Only businesses with `open: true` are shown.
- The search input filters by business name or category. The category dropdown filters by category.
- The Google Maps script must be served over http(s) for the API to work — opening `index.html` with `file://` will not work for Maps.

Security

- This demo uses a placeholder for the API key. Don't commit your secret API key to a public repo.
# shop_finder