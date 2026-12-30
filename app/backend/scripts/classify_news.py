"""Give the cards published before the topics appeared their topic. Runs once after the release; a card that already has one is left alone.

    python scripts/classify_news.py          # shows what would change
    python scripts/classify_news.py --apply
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

TOPICS = {
    "transport": ["avtobusy-novyj-god-2027", "vash-passazhir-rebenok-2026", "vvoz-avto-5-let", "drift-topar"],
    "events": ["novogodnyaya-noch-park-2027", "konkurs-novogodnyaya-sortirovka", "den-nezavisimosti-2026", "young-railwayman",
               "home-alone-return", "novyi-akim-taurbekov", "akim-vice-premier"],
    "weather": ["pogoda-novyj-god-2027", "smog-karaganda-zima"],
    "polls": ["itogi-2026-sortirovka-24"],
    "useful": ["posobiya-2027-kategoriya-semi", "zarplata-dekabr-2026", "whatsapp-svyazannye-ustrojstva", "elka-shtraf-vyrubka-2026",
               "salyut-novyj-god-pravila", "chto-izmenitsya-1-yanvarya-2027", "zimnie-kanikuly-2027", "podarok-10000-bonusov",
               "nds-lekarstva-2027", "moshenniki-poliklinika", "novyi-god-2027-vyhodnye", "mrp-2027-dva", "mzp-110-tysyach",
               "metallolom-lyuki", "december-holiday", "fines-2027", "russia-profile", "clothes-marking", "mzp-110000",
               "energy-drinks", "mat-online", "skip-school"],
}


async def main(apply: bool) -> None:
    from core.database import db_manager
    from services import useful

    await db_manager.init_db()
    async with db_manager.async_session_maker() as db:
        topic_of = {slug: topic for topic, slugs in TOPICS.items() for slug in slugs}
        for card in await useful.listing(db, include_drafts=True, limit=useful.FEED_MAX):
            topic = topic_of.get(card["slug"])
            if card.get("topic") or not topic:
                print(f"skip  {card['slug']}: {card.get('topic') or 'no topic in the list'}")
                continue
            if apply:
                await useful.set_marks(db, card["slug"], {"topic": topic})
            print(f"{'set ' if apply else 'plan'}  {card['slug']}: {topic}")


if __name__ == "__main__":
    asyncio.run(main("--apply" in sys.argv))
