import json
import sys

from seatfinder.cache import JsonCache
from seatfinder.catalog import Catalog
from seatfinder.config import Config
from seatfinder.errors import AuthError, SeatfinderError
from seatfinder.models import City, MovieRef
from seatfinder.providers.district import DistrictProvider


def main():
    city_key, date, movie_title, content_id, venue, session = sys.argv[1:]
    config = Config(timeout=8)
    provider = DistrictProvider(config, JsonCache(config, enabled=False))
    try:
        city = Catalog().resolve_city(city_key)
    except SeatfinderError:
        city = City(city_key, city_key, city_key, 0.0, 0.0)
    movie = MovieRef(title=movie_title, district_content_id=content_id)
    show_id = f"district|{venue}|{session}|{date}"
    results = provider.fetch_shows(city, movie, date, allow_empty=True)
    show = next((item for item in results.shows if item.show_id == show_id), None)
    matches = []
    if show is not None:
        seat_map = provider.fetch_seat_map(city, movie, show)
        matches.append({**show.to_dict(), "seat_map": seat_map.to_dict()})
    print(json.dumps({"schema_version": "1", "ok": True, "data": {"shows": matches}}))


if __name__ == "__main__":
    try:
        main()
    except AuthError:
        sys.exit(6)
    except SeatfinderError:
        sys.exit(4)
