"""
Generate high-craft procedural 2.5D Divine Crest Sprites (with bespoke mythic weapon/halo silhouettes),
3 vibrant 2.5D myth stage backgrounds (c6 Flaming Mountain, c7 Olympus-Asgard Bifrost, c8 Takamagahara-Nile),
and luminous skill emblems for any newly added Pantheon 2.0 assets, then update manifest.json.
Never overwrites existing hand-crafted/AI 2.5D chibi assets!
"""
import hashlib
import json
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src" / "data"
ASSETS = ROOT / "public" / "assets"

FAC_PAL = {
    "tian": ((255, 206, 86), (255, 246, 198), (156, 78, 12), (255, 118, 56)),
    "fan":  ((255, 168, 72), (255, 238, 186), (132, 58, 10), (255, 104, 152)),
    "xuan": ((68, 218, 255), (218, 252, 255), (14, 72, 134), (96, 255, 214)),
    "you":  ((184, 96, 255), (242, 212, 255), (62, 14, 106), (255, 68, 112)),
    "yao":  ((255, 88, 66),  (255, 224, 152), (110, 18, 24), (192, 64, 255)),
}

# Unique mythic silhouette motif per new deity
MOTIF = {
    "h_nezha": "ring_spear",
    "h_guanyu": "dragon_glaive",
    "h_mazu": "wave_lantern",
    "h_zeus": "thunder_bolt",
    "h_amaterasu": "solar_mirror",
    "h_wukong": "jingu_staff",
    "h_guanyin": "lotus_palm",
    "h_dizang": "monk_staff",
    "h_athena": "aegis_spear",
    "h_laojun": "taiji_furnace",
    "h_tongtian": "four_swords",
    "h_odin": "world_spear",
    "h_susanoo": "storm_blade",
    "h_yanluo": "abyss_book",
    "h_wuchang": "twin_chains",
    "h_anubis": "scales_ankh",
    "h_thor": "mjolnir",
    "h_niumowang": "bull_horns",
    "h_xingtian": "war_axe",
    "h_daji": "nine_tails",
}


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        r"C:\Windows\Fonts\msjhbd.ttc",
        r"C:\Windows\Fonts\kaiu.ttf",
        r"C:\Windows\Fonts\mingliub.ttc",
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    for p in candidates:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def draw_motif(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, motif: str, c_hot, c_main, c_acc):
    if motif == "jingu_staff":
        # Diagonal blazing Ruyi Jingu Bang with golden end bands
        draw.line((cx - r * 0.72, cy + r * 0.68, cx + r * 0.72, cy - r * 0.68), fill=c_acc, width=26)
        draw.line((cx - r * 0.72, cy + r * 0.68, cx + r * 0.72, cy - r * 0.68), fill=c_hot, width=10)
        for s in (-0.56, 0.56):
            px, py = cx + r * s, cy - r * s
            draw.ellipse((px - 22, py - 22, px + 22, py + 22), fill=c_main, outline=c_hot, width=5)
    elif motif == "thunder_bolt":
        pts = [(cx + 28, cy - r * 0.8), (cx - 42, cy - 8), (cx + 12, cy - 8), (cx - 32, cy + r * 0.8), (cx + 46, cy + 8), (cx - 6, cy + 8)]
        draw.polygon(pts, fill=c_hot, outline=c_main)
    elif motif == "mjolnir":
        draw.rectangle((cx - 14, cy - 10, cx + 14, cy + r * 0.78), fill=c_main, outline=c_hot, width=4)
        draw.rounded_rectangle((cx - 88, cy - 92, cx + 88, cy + 8), radius=16, fill=c_hot, outline=c_main, width=8)
        draw.line((cx - 60, cy - 42, cx + 60, cy - 42), fill=c_acc, width=8)
    elif motif == "four_swords":
        for ang in (-0.55, -0.18, 0.18, 0.55):
            dx, dy = math.sin(ang) * r * 0.82, -math.cos(ang) * r * 0.82
            draw.line((cx - dx * 0.5, cy - dy * 0.5, cx + dx, cy + dy), fill=c_main, width=16)
            draw.line((cx - dx * 0.4, cy - dy * 0.4, cx + dx, cy + dy), fill=c_hot, width=6)
    elif motif == "ring_spear":
        draw.ellipse((cx - 88, cy - 88, cx + 88, cy + 88), outline=c_main, width=16)
        draw.ellipse((cx - 88, cy - 88, cx + 88, cy + 88), outline=c_hot, width=5)
        draw.line((cx - r * 0.72, cy + r * 0.72, cx + r * 0.72, cy - r * 0.72), fill=c_acc, width=14)
        draw.polygon([(cx + r * 0.82, cy - r * 0.82), (cx + r * 0.48, cy - r * 0.65), (cx + r * 0.65, cy - r * 0.48)], fill=c_hot)
    elif motif == "solar_mirror":
        for i in range(12):
            a = (i / 12) * math.tau
            draw.polygon([
                (cx + math.cos(a) * (r * 0.88), cy + math.sin(a) * (r * 0.88)),
                (cx + math.cos(a + 0.14) * (r * 0.54), cy + math.sin(a + 0.14) * (r * 0.54)),
                (cx + math.cos(a - 0.14) * (r * 0.54), cy + math.sin(a - 0.14) * (r * 0.54)),
            ], fill=c_main)
        draw.ellipse((cx - 66, cy - 66, cx + 66, cy + 66), fill=c_hot, outline=c_acc, width=8)
    elif motif == "lotus_palm":
        for i in range(8):
            a = (i / 8) * math.tau
            px, py = cx + math.cos(a) * 62, cy + math.sin(a) * 62
            draw.ellipse((px - 36, py - 36, px + 36, py + 36), fill=c_acc, outline=c_hot, width=4)
        draw.ellipse((cx - 56, cy - 56, cx + 56, cy + 56), fill=c_hot, outline=c_main, width=6)
    elif motif == "dragon_glaive":
        draw.line((cx - r * 0.6, cy + r * 0.78, cx + r * 0.4, cy - r * 0.65), fill=c_main, width=16)
        draw.pieslice((cx - 45, cy - r * 0.88, cx + 115, cy + 12), start=220, end=20, fill=c_hot, outline=c_acc, width=7)
    elif motif == "scales_ankh":
        draw.line((cx, cy - 86, cx, cy + 84), fill=c_main, width=12)
        draw.line((cx - 88, cy - 42, cx + 88, cy - 42), fill=c_hot, width=10)
        for sx in (-78, 78):
            draw.arc((cx + sx - 36, cy - 6, cx + sx + 36, cy + 50), 0, 180, fill=c_hot, width=8)
            draw.line((cx + sx, cy - 42, cx + sx - 28, cy + 20), fill=c_main, width=4)
            draw.line((cx + sx, cy - 42, cx + sx + 28, cy + 20), fill=c_main, width=4)
    elif motif == "aegis_spear":
        draw.polygon([(cx, cy - 92), (cx + 76, cy - 48), (cx + 62, cy + 48), (cx, cy + 92), (cx - 62, cy + 48), (cx - 76, cy - 48)], fill=c_main, outline=c_hot, width=8)
        draw.line((cx - 85, cy + 85, cx + 85, cy - 85), fill=c_hot, width=12)
    elif motif == "world_spear":
        draw.line((cx, cy - r * 0.82, cx, cy + r * 0.82), fill=c_hot, width=14)
        for dy in (-35, 10, 48):
            draw.arc((cx - 75, cy + dy - 35, cx + 75, cy + dy + 35), 200, 340, fill=c_main, width=7)
    elif motif == "taiji_furnace":
        draw.ellipse((cx - 76, cy - 76, cx + 76, cy + 76), fill=c_main, outline=c_hot, width=8)
        draw.pieslice((cx - 76, cy - 76, cx + 76, cy + 76), 90, 270, fill=c_hot)
        draw.ellipse((cx - 38, cy - 76, cx + 38, cy), fill=c_hot)
        draw.ellipse((cx - 38, cy, cx + 38, cy + 76), fill=c_main)
        draw.ellipse((cx - 12, cy - 50, cx + 12, cy - 26), fill=c_main)
        draw.ellipse((cx - 12, cy + 26, cx + 12, cy + 50), fill=c_hot)
    elif motif == "war_axe":
        draw.line((cx, cy - 88, cx, cy + 88), fill=c_main, width=16)
        draw.pieslice((cx - 108, cy - 78, cx + 108, cy + 48), 145, 215, fill=c_hot, outline=c_acc, width=7)
        draw.pieslice((cx - 108, cy - 78, cx + 108, cy + 48), 325, 35, fill=c_hot, outline=c_acc, width=7)
    elif motif == "nine_tails":
        for i in range(-4, 5):
            a = -math.pi / 2 + i * 0.28
            px, py = cx + math.cos(a) * r * 0.78, cy + math.sin(a) * r * 0.78
            draw.line((cx, cy + 48, px, py), fill=c_acc if i % 2 else c_hot, width=18)
    elif motif == "bull_horns":
        draw.arc((cx - 105, cy - 95, cx + 105, cy + 45), 10, 170, fill=c_hot, width=22)
        draw.ellipse((cx - 48, cy - 10, cx + 48, cy + 76), fill=c_main, outline=c_hot, width=7)
    elif motif == "twin_chains":
        for off in (-32, 32):
            for k in range(-2, 3):
                draw.ellipse((cx + off - 18, cy + k * 28 - 18, cx + off + 18, cy + k * 28 + 18), outline=c_hot if off > 0 else c_main, width=8)
    elif motif == "wave_lantern":
        for wy in (28, 56):
            draw.arc((cx - 88, cy + wy - 24, cx + 88, cy + wy + 24), 190, 350, fill=c_acc, width=12)
        draw.ellipse((cx - 46, cy - 72, cx + 46, cy + 28), fill=c_hot, outline=c_main, width=8)
    elif motif == "storm_blade":
        draw.arc((cx - 88, cy - 88, cx + 88, cy + 88), 210, 40, fill=c_acc, width=16)
        draw.line((cx - 68, cy + 68, cx + 76, cy - 76), fill=c_hot, width=16)
    else:
        # Ornate celestial star crest
        for i in range(8):
            a = (i / 8) * math.tau
            L = r * (0.85 if i % 2 == 0 else 0.56)
            draw.line((cx, cy, cx + math.cos(a) * L, cy + math.sin(a) * L), fill=c_hot if i % 2 == 0 else c_main, width=12)
        draw.ellipse((cx - 40, cy - 40, cx + 40, cy + 40), fill=c_hot, outline=c_acc, width=7)


def make_deity_crest(dst: Path, name: str, pantheon: str, faction: str, motif: str, is_boss: bool = False) -> None:
    S = 512
    c_main, c_hot, c_dark, c_acc = FAC_PAL.get(faction, FAC_PAL["yao"])
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx, cy = S // 2, int(S * 0.46)

    # Outer radiant halo rays
    for i in range(16):
        a = (i / 16) * math.tau
        L = 225 if i % 2 == 0 else 185
        gd.polygon([
            (cx, cy),
            (cx + math.cos(a - 0.08) * L, cy + math.sin(a - 0.08) * L),
            (cx + math.cos(a + 0.08) * L, cy + math.sin(a + 0.08) * L),
        ], fill=(*c_main, 88 if i % 2 == 0 else 48))
    gd.ellipse((cx - 175, cy - 175, cx + 175, cy + 175), fill=(*c_main, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(18))
    img.alpha_composite(glow)

    d = ImageDraw.Draw(img)
    # Ornate metallic outer divine ring + inner obsidian medallion
    d.ellipse((cx - 166, cy - 166, cx + 166, cy + 166), fill=(*c_dark, 238), outline=(*c_main, 255), width=10)
    d.ellipse((cx - 150, cy - 150, cx + 150, cy + 150), outline=(*c_hot, 220), width=4)
    # 8 jewel studs on bezel
    for i in range(8):
        a = (i / 8) * math.tau
        jx, jy = cx + math.cos(a) * 158, cy + math.sin(a) * 158
        d.ellipse((jx - 8, jy - 8, jx + 8, jy + 8), fill=(*c_hot, 255), outline=(*c_dark, 255), width=2)

    # Draw bespoke weapon / divine symbol motif inside medallion
    draw_motif(d, cx, cy - 6, 132, motif, (*c_hot, 255), (*c_main, 255), (*c_acc, 255))

    # Emblematic character seal stamp at center-bottom + ribbon banner
    short = name.split("・")[-1][:4]
    tag = pantheon[:4] if pantheon else ("魔王" if is_boss else "神魔")
    f_big = load_font(54 if len(short) <= 3 else 44)
    f_sm = load_font(22)

    # Gilded bottom plaque
    d.rounded_rectangle((cx - 146, cy + 122, cx + 146, cy + 206), radius=24, fill=(22, 16, 32, 242), outline=(*c_main, 255), width=5)
    d.rounded_rectangle((cx - 140, cy + 128, cx + 140, cy + 200), radius=20, outline=(*c_hot, 160), width=2)
    bbox = d.textbbox((0, 0), short, font=f_big)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text((cx - tw / 2 + 2, cy + 164 - th / 2 + 2), short, font=f_big, fill=(0, 0, 0, 220))
    d.text((cx - tw / 2, cy + 164 - th / 2 - 4), short, font=f_big, fill=(*c_hot, 255))

    # Top pantheon badge
    d.rounded_rectangle((cx - 72, cy - 196, cx + 72, cy - 156), radius=16, fill=(*c_dark, 245), outline=(*c_hot, 230), width=3)
    tb = d.textbbox((0, 0), tag, font=f_sm)
    d.text((cx - (tb[2] - tb[0]) / 2, cy - 176 - (tb[3] - tb[1]) / 2 - 2), tag, font=f_sm, fill=(*c_hot, 255))

    dst.parent.mkdir(parents=True, exist_ok=True)
    img.save(dst, format="PNG", optimize=True)


def make_skill_icon(dst: Path, faction: str, motif: str) -> None:
    S = 160
    c_main, c_hot, c_dark, c_acc = FAC_PAL.get(faction, FAC_PAL["tian"])
    img = Image.new("RGBA", (S, S), (*c_dark, 255))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((4, 4, S - 5, S - 5), radius=24, fill=(*c_dark, 255), outline=(*c_main, 255), width=5)
    draw_motif(d, S // 2, S // 2, 54, motif, (*c_hot, 255), (*c_main, 255), (*c_acc, 255))
    dst.parent.mkdir(parents=True, exist_ok=True)
    img.save(dst, format="PNG", optimize=True)


def make_chapter_bg(dst: Path, theme: str) -> None:
    """Render a vibrant luminous 1280x720 2.5D celestial arena stage with perspective jade/stone terrace."""
    W, H = 1280, 720
    y = np.linspace(0, 1, H)[:, None]
    x = np.linspace(0, 1, W)[None, :]

    if theme == "c6":
        # Flaming Mountain Celestial Canyon (warm sunset crimson-gold sky + obsidian-gold terrace)
        top, mid, bot = np.array([78, 22, 48]), np.array([236, 118, 56]), np.array([255, 206, 114])
        floor_c = (74, 44, 42)
        line_c = (255, 178, 72)
    elif theme == "c7":
        # Olympus & Asgard Bifrost (radiant cerulean + aurora emerald-gold + white marble terrace)
        top, mid, bot = np.array([34, 88, 172]), np.array([106, 198, 246]), np.array([255, 232, 186])
        floor_c = (218, 224, 236)
        line_c = (242, 202, 108)
    else:
        # Takamagahara & Nile Cosmic Convergence (royal indigo-violet + golden solar horizon + sandstone-gold terrace)
        top, mid, bot = np.array([42, 34, 98]), np.array([178, 92, 148]), np.array([255, 214, 132])
        floor_c = (196, 166, 128)
        line_c = (255, 218, 112)

    sky = np.where(y < 0.52, top * (1 - y / 0.52) + mid * (y / 0.52), mid * (1 - (y - 0.52) / 0.48) + bot * ((y - 0.52) / 0.48))
    # Radiant sun/aurora glow in upper center
    sun = np.exp(-((x - 0.52) ** 2 * 10 + (y - 0.28) ** 2 * 16))
    sky = np.clip(sky[:, None, :] + sun[:, :, None] * np.array([120, 105, 80]), 0, 255).astype(np.uint8)
    img = Image.fromarray(sky, mode="RGB")
    d = ImageDraw.Draw(img, "RGBA")

    # Distant mountain silhouettes & mythical landmarks
    peaks = [(0, 440), (140, 210), (310, 390), (490, 260), (680, 360), (860, 190), (1080, 340), (1280, 230), (1280, 500), (0, 500)]
    d.polygon(peaks, fill=(top[0] // 2 + 28, top[1] // 2 + 24, top[2] // 2 + 44, 190))

    # Cloud mist band separating sky & 2.5D stone terrace
    for cx in range(-40, W + 120, 110):
        d.ellipse((cx - 110, 360, cx + 110, 480), fill=(255, 244, 228, 125))

    # 2.5D Perspective Battle Terrace (lower 42% of frame)
    hy = 435
    d.rectangle((0, hy, W, H), fill=(*floor_c, 255))
    # Balustrade along back edge
    d.rectangle((0, hy - 26, W, hy + 6), fill=(min(255, floor_c[0] + 24), min(255, floor_c[1] + 22), min(255, floor_c[2] + 24), 255))
    d.line((0, hy - 26, W, hy - 26), fill=(*line_c, 220), width=4)
    for px in range(40, W, 120):
        d.rectangle((px - 10, hy - 42, px + 10, hy + 6), fill=(min(255, floor_c[0] + 34), min(255, floor_c[1] + 30), min(255, floor_c[2] + 30), 255), outline=(*line_c, 180), width=2)

    # Perspective radial tiles & sacred center arena emblem
    for i in range(-6, 7):
        x0 = W // 2 + i * 95
        x1 = W // 2 + i * 245
        d.line((x0, hy + 6, x1, H), fill=(*line_c, 95), width=2)
    for row in (485, 550, 630):
        d.line((0, row, W, row), fill=(*line_c, 85), width=2)
    d.ellipse((W // 2 - 240, hy + 58, W // 2 + 240, hy + 222), outline=(*line_c, 185), width=5)
    d.ellipse((W // 2 - 160, hy + 84, W // 2 + 160, hy + 196), outline=(*line_c, 140), width=3)

    dst.parent.mkdir(parents=True, exist_ok=True)
    img.save(dst, format="PNG", optimize=True)


def run() -> None:
    heroes = json.loads((DATA / "heroes.json").read_text(encoding="utf-8"))
    skills = json.loads((DATA / "skills.json").read_text(encoding="utf-8"))
    world = json.loads((DATA / "world.json").read_text(encoding="utf-8"))
    manifest_path = ASSETS / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assets_map = manifest.setdefault("assets", {})

    created = 0
    # 1. Missing Hero sprites
    for h in heroes:
        p = ASSETS / "heroes" / f"{h['id']}.png"
        if not p.exists():
            make_deity_crest(p, h["name"], h.get("pantheon", ""), h["faction"], MOTIF.get(h["id"], "star"), False)
            created += 1

    # 2. Missing Enemy sprites
    for e in world["enemies"]:
        p = ASSETS / "enemies" / f"{e['id']}.png"
        if not p.exists():
            m = "nine_tails" if "yamata" in e["id"] or "xiangliu" in e["id"] else "war_axe" if e["arch"] == "boss" else "storm_blade"
            make_deity_crest(p, e["name"], "魔王" if e["arch"] == "boss" else "妖魔", e["faction"], m, e["arch"] == "boss")
            created += 1

    # 3. Missing Chapter backgrounds
    for ch in world["chapters"]:
        p = ASSETS / "bg" / f"{ch['id']}.png"
        if not p.exists():
            make_chapter_bg(p, ch["id"])
            created += 1

    # 4. Missing Skill icons (active, ultimate, passive, basic)
    hero_by = {h["id"]: h for h in heroes}
    for s in skills:
        p = ASSETS / "skills" / f"{s['id']}.png"
        if not p.exists():
            h = hero_by.get(s["hero"], {})
            make_skill_icon(p, h.get("faction", "tian"), MOTIF.get(s["hero"], "star"))
            created += 1
    for h in heroes:
        p = ASSETS / "skills" / f"basic_{h['id']}.png"
        if not p.exists():
            make_skill_icon(p, h["faction"], MOTIF.get(h["id"], "star"))
            created += 1

    # 5. Synchronize every expected entry into manifest.json with fresh SHA-256
    need = []
    for h in heroes:
        need.append((f"heroes/{h['id']}.png", f"hero_{h['id']}"))
        need.append((f"skills/basic_{h['id']}.png", f"skill_basic_{h['id']}"))
    for e in world["enemies"]:
        need.append((f"enemies/{e['id']}.png", f"enemy_{e['id']}"))
    for ch in world["chapters"]:
        need.append((f"bg/{ch['id']}.png", f"bg_{ch['id']}"))
    for s in skills:
        need.append((f"skills/{s['id']}.png", f"skill_{s['id']}"))

    for rel, mid in need:
        full = ASSETS / rel
        if full.exists():
            assets_map[mid] = {
                "file": f"public/assets/{rel}",
                "sha256": hashlib.sha256(full.read_bytes()).hexdigest(),
            }

    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Generated {created} new myth assets and synchronized manifest ({len(assets_map)} total entries)")


if __name__ == "__main__":
    run()
