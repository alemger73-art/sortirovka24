"""Ready templates of the studio: one photo of the resident in, an effect out — no prompt to write.

A template is one or two steps: "edit" redraws the photo with Nano Banana keeping the face, "video" animates
a picture with Kling. Two steps make «me as … and alive». The price follows the cost like the free studio.
Names of studios, brands and real people are not used in prompts.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Optional

EDIT = "fal-ai/nano-banana/edit"
ANIMATE = "fal-ai/kling-video/v2.5-turbo/pro/image-to-video"
COST = {"edit": 0.039, "video": 0.07 * 5}
KEEP = ("Keep the person's face, identity, age and skin tone exactly as in the photo, photorealistic face likeness. ")


@dataclass(frozen=True)
class Preset:
    id: str
    group: str
    title: str
    about: str
    edit: Optional[str] = None      # how to redraw the photo
    motion: Optional[str] = None    # how the picture moves

    @property
    def kind(self) -> str:
        return "video" if self.motion else "image"

    def steps(self) -> list[tuple[str, str]]:
        return ([("edit", EDIT)] if self.edit else []) + ([("video", ANIMATE)] if self.motion else [])

    def usd(self) -> float:
        return sum(COST[name] for name, _ in self.steps())


VFX, LOOKS, PORTRAITS, HOLIDAY, LOCAL = "Видео-эффекты", "Образы", "Портреты и аватарки", "Праздник", "Наше, казахское"

PRESETS: dict[str, Preset] = {p.id: p for p in (
    # ---- one photo → a short effect video (motion only) ----
    Preset("bullet-time", VFX, "Bullet time", "Время замирает, камера облетает вас по кругу, как в кино.",
           motion="Bullet time effect: time freezes, tiny particles hang in the air, the camera smoothly orbits 180 degrees around the person, cinematic."),
    Preset("earth-zoom", VFX, "Зум из космоса", "Камера улетает от вас вверх — до вида Земли из космоса.",
           motion="Earth zoom out: the camera rapidly pulls straight up from the person, through the clouds, up to a view of planet Earth from space, seamless continuous shot."),
    Preset("clones", VFX, "Клоны", "Рядом с вами появляются ваши копии.",
           motion="Several identical clones of the same person step into the frame one by one and stand beside them, same clothes, natural motion, camera still."),
    Preset("explosion", VFX, "Взрыв за спиной", "Спокойно идёте, а позади — эффектный взрыв, как в боевике.",
           motion="The person walks calmly towards the camera while a huge cinematic fireball explosion erupts far behind them, debris and smoke, action movie shot, nobody gets hurt."),
    Preset("levitation", VFX, "Левитация", "Вы медленно поднимаетесь в воздух.",
           motion="The person slowly levitates up off the ground, calm face, clothes and hair gently floating, soft glowing dust, magical atmosphere."),
    Preset("disintegration", VFX, "Рассыпаться в пыль", "Вы рассыпаетесь на сияющие частицы.",
           motion="The person slowly disintegrates into glowing golden particles carried away by the wind, starting from the shoulders, cinematic, calm."),
    Preset("angel-wings", VFX, "Крылья ангела", "За спиной раскрываются белые крылья.",
           motion="Large white feathered angel wings unfold from behind the person's back, soft heavenly light, feathers drifting, camera slowly pushes in."),
    Preset("superhero-fly", VFX, "Взлёт супергероя", "Вы взмываете в небо, как супергерой.",
           motion="The person crouches and launches into the sky like a superhero, dust and wind burst from the ground, the camera tilts up following the flight."),
    Preset("dolly-360", VFX, "Облёт 360°", "Камера плавно облетает вас вокруг.",
           motion="Smooth 360 degree camera orbit around the person, the person stays still and smiles, steady cinematic motion."),
    Preset("melting", VFX, "Плавится как воск", "Мир вокруг начинает плавиться.",
           motion="The background around the person starts to melt like hot wax and drips down surreally while the person stays unchanged and looks around."),
    # ---- looks: the photo redrawn, then alive ----
    Preset("cartoon-3d", LOOKS, "3D-мультфильм", "Вы — герой семейного 3D-мультика.",
           edit="Redraw this photo as a character of a modern family 3D animated feature film: big expressive eyes, soft stylized shapes, "
                "cinematic warm lighting, keep the recognisable features, hair and clothes."),
    Preset("anime", LOOKS, "Аниме", "Рисованное аниме в мягких пастельных тонах.",
           edit="Redraw this photo as a hand-drawn anime film frame with soft pastel watercolor backgrounds and gentle light, keep the recognisable features, hair and clothes."),
    Preset("anime-alive", LOOKS, "Аниме + оживить", "Аниме-версия вас, которая двигается.",
           edit="Redraw this photo as a hand-drawn anime film frame with soft pastel watercolor backgrounds and gentle light, keep the recognisable features, hair and clothes.",
           motion="The anime character breathes, blinks, the wind moves the hair and leaves drift by, gentle hand-drawn animation."),
    Preset("superhero", LOOKS, "Супергерой", "Вы в костюме собственного супергероя.",
           edit=KEEP + "Dress the person in an original superhero suit with a cape and an invented emblem, heroic pose on a city rooftop at sunset, epic cinematic poster look."),
    Preset("astronaut", LOOKS, "Космонавт", "Вы в скафандре на фоне Земли.",
           edit=KEEP + "Put the person in a white spacesuit inside a space station window with planet Earth behind, realistic photo."),
    Preset("medieval-knight", LOOKS, "Рыцарь / королева", "Средневековый образ в замке.",
           edit=KEEP + "Turn the person into a medieval knight in shining armour if a man, or a queen in a rich gown with a crown if a woman, inside a stone castle hall, oil painting look."),
    Preset("oil-portrait", LOOKS, "Портрет маслом", "Классический портрет, как в музее.",
           edit=KEEP + "Repaint as a classical museum oil portrait with visible brush strokes, dark background, golden frame light."),
    Preset("retro-90s", LOOKS, "Фото из 90-х", "Как будто снимок с плёночной мыльницы.",
           edit=KEEP + "Make it look like a 1990s film snapshot: point-and-shoot flash, film grain, slightly faded colours, date stamp in the corner, 90s clothes and room."),
    # ---- portraits for profiles and CVs ----
    Preset("business-headshot", PORTRAITS, "Деловой портрет", "Для резюме, LinkedIn, визитки.",
           edit=KEEP + "Make a professional business headshot: neat business clothes, soft studio light, plain light-grey background, shoulders up, sharp focus."),
    Preset("studio-portrait", PORTRAITS, "Студийная фотосессия", "Как после профессиональной фотосессии.",
           edit=KEEP + "Make a high-end studio portrait photo: beautiful soft light, shallow depth of field, elegant styling, magazine quality."),
    Preset("avatar-3d", PORTRAITS, "3D-аватарка", "Милая объёмная аватарка для соцсетей.",
           edit="Make a cute 3D avatar of this person for a profile picture: stylized 3D figure, head and shoulders, bright single-colour background, keep hair, glasses and features."),
    # ---- holidays ----
    Preset("new-year-portrait", HOLIDAY, "Новогодний портрет", "Вы у ёлки с огоньками и снегом.",
           edit=KEEP + "Place the person in a cozy New Year scene by a decorated fir tree with warm garland lights and gentle snow outside the window, festive clothes, photo."),
    Preset("new-year-alive", HOLIDAY, "Новогоднее чудо", "Новогодний образ, который оживает: снег, огоньки.",
           edit=KEEP + "Place the person outdoors on a snowy winter evening among fir trees with warm garland lights, festive winter clothes, photo.",
           motion="Snow falls, garland lights twinkle, the person smiles and looks up at the snowflakes, gentle camera push in."),
    Preset("snow-queen", HOLIDAY, "Зимняя сказка", "Образ Снегурочки или зимнего волшебника.",
           edit=KEEP + "Turn the person into a fairy-tale winter character: an icy blue embroidered costume with white fur and a sparkling frost crown, magical snowy forest, photo."),
    # ---- local ----
    Preset("kazakh-costume", LOCAL, "В национальном костюме", "Вы в казахском национальном костюме.",
           edit=KEEP + "Dress the person in a festive Kazakh national costume (shapan with ornaments and a takiya or saukele for a woman, shapan and kalpak for a man), steppe and yurt in the background, photo."),
    Preset("steppe-rider", LOCAL, "Всадник в степи", "Вы скачете на коне по степи.",
           edit=KEEP + "The person rides a beautiful horse across the wide Kazakh steppe at golden hour, traditional clothes, photo.",
           motion="The horse gallops across the steppe, dust rises, the clothes flutter in the wind, the camera tracks alongside."),
    Preset("yurt-evening", LOCAL, "Вечер в юрте", "Уютный вечер в юрте за дастарханом.",
           edit=KEEP + "Place the person inside a decorated Kazakh yurt at a festive dastarkhan with tea and baursaks, warm evening light, photo."),
)}


def price(preset: Preset, settings: dict) -> int:
    credits = preset.usd() * float(settings["usd_rate"]) * float(settings["markup"])
    return max(10, int(math.ceil(credits / 10.0)) * 10)


def public_list(settings: dict) -> list[dict]:
    covers = settings.get("covers") or {}
    return [{"id": p.id, "group": p.group, "title": p.title, "about": p.about, "kind": p.kind,
             "price": price(p, settings), "cover": covers.get(p.id)} for p in PRESETS.values()]
