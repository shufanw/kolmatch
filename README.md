# YouTube KOL Match Engine (GitHub Pages)

This project is a static webpage version of the original Streamlit marketing tool.

## Files

- `index.html`: page structure
- `styles.css`: visual design and responsive layout
- `app.js`: YouTube API calls and creator scoring logic
- `kol_match_engine_streamlit_app.py`: original Streamlit version (kept for reference)

## Publish on GitHub Pages

1. Push this repository to GitHub.
2. In GitHub, open `Settings` -> `Pages`.
3. Under `Build and deployment`, set:
   - `Source`: `Deploy from a branch`
   - `Branch`: `main` (or your default branch), folder `/ (root)`
4. Save. GitHub will publish your page in about 1-2 minutes.

## Use the tool

1. Open the published page URL.
2. Enter a YouTube Data API v3 key.
3. Set target audience + keywords.
4. Click `Find Matched Creators`.

## Notes

- The API key is used only in the browser; there is no backend.
- For production usage, restrict your YouTube API key by HTTP referrer in Google Cloud Console.
