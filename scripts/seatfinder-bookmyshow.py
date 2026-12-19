import json
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from seatfinder.catalog import Catalog
from seatfinder.config import Config
from seatfinder.errors import SeatfinderError
from seatfinder.http import multipart_fields
from seatfinder.models import Show
from seatfinder.providers.bms import BookMyShowProvider, decode_bms_seat_layout


def read_json(request):
    with urlopen(request, timeout=8) as response:
        data = response.read(2 * 1024 * 1024 + 1)
    if len(data) > 2 * 1024 * 1024:
        raise ValueError("Seat response too large")
    return json.loads(data)


def main():
    city, date, title, event, venue, session = sys.argv[1:]
    date_code = date.replace("-", "")
    origin = "https://in.bookmyshow.com"
    try:
        region = Catalog().resolve_city(city).bms_region
    except SeatfinderError:
        region = None
    if not region:
        payload = read_json(Request(origin + "/api/explore/v1/discover/regions"))
        regions = payload.get("BookMyShow", payload)
        region = next((item["RegionCode"] for item in
                       regions.get("TopCities", []) + regions.get("OtherCities", [])
                       if city in {str(item.get("RegionSlug", "")).lower(),
                                   str(item.get("RegionCode", "")).lower()}), None)
    if not region:
        sys.exit(4)
    primary_url = origin + "/api/movies-data/seatlayout/v1/primary?" + urlencode({
        "eventCode": event, "dateCode": date_code,
        "regionCode": region, "venueCode": venue,
    })
    primary = read_json(Request(primary_url, headers={"Accept": "application/json"}))["data"]
    venue_data = primary["venue"]
    if primary["eventData"]["eventCode"] != event or venue_data["venueCode"] != venue:
        sys.exit(4)
    match = next((item for item in primary["showTimes"] if
                  str(item["sessionId"]) == session and item["showDateCode"] == date_code), None)
    if match is None:
        sys.exit(4)

    fields = {f"strParam{index}": "" for index in range(1, 11)}
    fields.update({
        "strAppCode": "WEBV2", "lngTransactionIdentifier": "0",
        "strCommand": "GETSEATLAYOUT", "strVenueCode": venue, "strParam1": session,
        "strParam2": "WEB", "strParam5": venue_data.get("showSeatNo") or "Y",
        "strParam6": "N", "strParam7": "N", "strFormat": "json",
    })
    body, content_type = multipart_fields(fields)
    envelope = read_json(Request("https://services-in.bookmyshow.com/doTrans.aspx", data=body, headers={
        "Accept": "application/json", "Content-Type": content_type,
        "Origin": origin, "Referer": origin + "/", "x-app-code": "WEBV2",
    }))["BookMyShow"]
    if str(envelope.get("blnSuccess")).lower() != "true":
        sys.exit(4)

    config = Config()
    show = Show(
        platform="bms", show_id=f"bms|{venue}|{session}|{date}", movie_title=title,
        city=city, venue_id=venue, venue_name=venue_data["venueName"], screen="",
        starts_at=date, area_counts=[
            {"code": item["areaCatCode"], "label": item["priceDesc"], "price": item["curPrice"]}
            for item in match.get("categories", [])
        ],
    )
    decoded = decode_bms_seat_layout(envelope["strData"], config.bms_seat_key)
    seat_map = BookMyShowProvider(config)._parse_layout(show, decoded).to_dict()
    seat_map["screen_side"] = "bottom"
    print(json.dumps({"schema_version": "1", "ok": True, "data": {
        "shows": [{**show.to_dict(), "seat_map": seat_map}],
    }}))


if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        sys.exit(6 if error.code in (401, 403) else 4)
    except (URLError, TimeoutError, SeatfinderError, KeyError, TypeError, ValueError):
        sys.exit(4)
