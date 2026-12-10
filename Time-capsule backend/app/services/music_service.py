"""Read song metadata and stream previews from the iTunes catalog."""
from httpx import AsyncClient, HTTPError
from pydantic import ValidationError

from app.exceptions import MusicSearchUnavailableError
from app.schemas.capsule import Song

SEARCH_URL = "https://itunes.apple.com/search"
RESULT_LIMIT = 8


async def search_itunes(term: str) -> list[Song]:
    try:
        async with AsyncClient(timeout=5.0) as client:
            response = await client.get(
                SEARCH_URL,
                params={
                    "term": term,
                    "country": "US",
                    "media": "music",
                    "entity": "song",
                    "limit": RESULT_LIMIT,
                },
            )
            response.raise_for_status()
            data = response.json()
    except (HTTPError, ValueError) as exc:
        raise MusicSearchUnavailableError(
            "Couldn’t reach the iTunes catalog. Try searching again in a moment."
        ) from exc

    if not isinstance(data, dict) or not isinstance(data.get("results"), list):
        raise MusicSearchUnavailableError("iTunes returned an unexpected response. Try searching again.")

    songs = []
    for result in data["results"][:RESULT_LIMIT]:
        if not isinstance(result, dict) or result.get("kind") != "song":
            continue
        try:
            song = Song(
                title=result.get("trackName"),
                artist=result.get("artistName"),
                preview_url=result.get("previewUrl"),
                artwork=result.get("artworkUrl100") or result.get("artworkUrl60"),
            )
        except ValidationError:
            continue
        songs.append(song)
    return songs
