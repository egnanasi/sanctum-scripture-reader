# SANCTUM

SANCTUM is a mobile-first immersive KJV Scripture reading web app. This first version focuses on a quiet reading experience: canonical plans, story-style segments, local progress, highlights, saved verses, and private reflections.

It also includes Open Bible browsing, so readers can choose any book and chapter, optionally begin at a specific verse, and continue in the same immersive reader used by guided plans.

## Data

The app vendors a local public-domain Bible SuperSearch KJV dataset at `public/data/biblesupersearch-kjv.json`. It is loaded directly by the browser and transformed into verse records with:

- `book`
- `book_order`
- `testament`
- `chapter`
- `verse`
- `text`

The original text includes paragraph markers, which SANCTUM uses for more natural paragraph flow.

## Run

```bash
npm install
npm run dev
```

Open the local URL shown by Vite.

For a dependency-free local preview, you can also run:

```bash
python3 -m http.server 5173
```

Then open `http://127.0.0.1:5173`.
