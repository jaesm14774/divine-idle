"""
Chroma-key matting + color despill + framing tool for 2.5D chibi sprites and backgrounds.
Also updates godot/assets/manifest.json SHA-256 hashes so `npm run check:assets` stays green.
"""
import argparse
import hashlib
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image


def chroma_matting(img: Image.Image, key: str, max_dim: int = 640, clean_red_glow: bool = False) -> Image.Image:
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    h, w = r.shape

    if key == "green":
        # Green dominance over red and blue
        spill = g - np.maximum(r, b)
        # Distance to pure green (0, 255, 0)
        dist = np.sqrt(r * r + (255.0 - g) ** 2 + b * b)
        # Softness thresholds tuned for JPEG chroma-key images
        lo, hi = 20.0, 72.0
        hole_spill = 85.0
        hole_dist = 145.0
    elif key == "magenta":
        # Magenta dominance: both R and B strongly exceed G
        spill = np.minimum(r, b) - g
        dist = np.sqrt((255.0 - r) ** 2 + g * g + (255.0 - b) ** 2)
        lo, hi = 20.0, 72.0
        hole_spill = 85.0
        hole_dist = 145.0
    else:
        raise ValueError(f"Unsupported key: {key}")

    # Step 1: Flood-fill background from image borders through candidate background pixels
    cand = (spill > lo) | (dist < 130.0)
    bg_mask = np.zeros((h, w), dtype=bool)
    q = deque()

    for x in range(w):
        if cand[0, x]:
            bg_mask[0, x] = True
            q.append((0, x))
        if cand[h - 1, x]:
            bg_mask[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if cand[y, 0] and not bg_mask[y, 0]:
            bg_mask[y, 0] = True
            q.append((y, 0))
        if cand[y, w - 1] and not bg_mask[y, w - 1]:
            bg_mask[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and cand[ny, nx]:
                bg_mask[ny, nx] = True
                q.append((ny, nx))

    # Step 2: Also capture enclosed holes (between limbs, staff, ribbons) that are strongly pure key color
    strong_holes = (~bg_mask) & (spill > hole_spill) & (dist < hole_dist)
    hq = deque(zip(*np.where(strong_holes)))
    for cy, cx in list(hq):
        bg_mask[cy, cx] = True
    while hq:
        cy, cx = hq.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and cand[ny, nx]:
                bg_mask[ny, nx] = True
                hq.append((ny, nx))

    # Step 3: Compute smooth anti-aliased alpha in the background + fringe zone
    alpha = np.full((h, w), 255.0, dtype=np.float32)
    # Pixels in bg_mask get soft matte based on spill
    t = np.clip((spill - lo) / (hi - lo), 0.0, 1.0)
    soft_alpha = (1.0 - t) * 255.0
    alpha = np.where(bg_mask, soft_alpha, 255.0)

    # Dilate bg_mask by 2px to detect edge fringe pixels for despill & JPEG halo cleanup
    dil1 = bg_mask.copy()
    for _ in range(2):
        p = np.pad(dil1, 1, mode="edge")
        dil1 = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    fringe = dil1 & (alpha > 0)

    # Slightly tighten semi-transparent JPEG halo edges
    alpha = np.where(bg_mask & (alpha < 180.0), np.clip((alpha - 28.0) * 1.18, 0.0, 255.0), alpha)

    # Step 4: Color despill — eliminate green / magenta bounce light on edges and translucent pixels
    out_r, out_g, out_b = r.copy(), g.copy(), b.copy()
    if key == "green":
        # Global gentle despill where green exceeds max(r, b) in fringe/semi-transparent regions
        limit = np.maximum(out_r, out_b)
        excess = np.maximum(0.0, out_g - limit)
        # Stronger despill in fringe & translucent areas, mild elsewhere
        strength = np.where(fringe | (alpha < 250.0), 1.0, 0.35)
        out_g = out_g - excess * strength
        # Compensate luminance slightly on bright rim pixels
        boost = excess * strength * 0.12
        out_r = np.clip(out_r + boost, 0.0, 255.0)
        out_b = np.clip(out_b + boost, 0.0, 255.0)

        if clean_red_glow:
            # Red translucent energy mixed with neon green becomes olive/yellow-green near bg_mask.
            # Expand bg_mask by 7px and un-mix green contamination from red/orange glow fringes.
            dil_g = bg_mask.copy()
            for _ in range(7):
                p = np.pad(dil_g, 1, mode="edge")
                dil_g = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
            olive = dil_g & (alpha > 0) & (out_g > out_b + 18.0) & (out_r > out_b + 15.0) & (out_g > out_r * 0.52)
            # Estimate green-screen bleed ratio and fade + restore crimson hue
            bleed = np.clip((out_g - out_b) / 145.0, 0.0, 1.0)
            alpha = np.where(olive, alpha * np.clip(1.0 - bleed * 0.92, 0.0, 1.0), alpha)
            out_g = np.where(olive, np.minimum(out_g, out_b + 12.0), out_g)
            out_r = np.where(olive, np.clip(out_r * 1.15, 0.0, 255.0), out_r)
    elif key == "magenta":
        # Reduce excess magenta (R and B simultaneously higher than G) on fringe/edge pixels
        excess = np.maximum(0.0, np.minimum(out_r, out_b) - out_g)
        strength = np.where(fringe | (alpha < 250.0), 1.0, 0.35)
        out_r = np.clip(out_r - excess * strength * 0.85, 0.0, 255.0)
        out_b = np.clip(out_b - excess * strength * 0.85, 0.0, 255.0)
        out_g = np.clip(out_g + excess * strength * 0.25, 0.0, 255.0)

    # Zero RGB on fully transparent pixels to prevent fringe bleeding under bilinear scaling
    zero = alpha <= 1.0
    out_r = np.where(zero, 0.0, out_r)
    out_g = np.where(zero, 0.0, out_g)
    out_b = np.where(zero, 0.0, out_b)
    alpha = np.where(zero, 0.0, alpha)

    out = np.stack([out_r, out_g, out_b, alpha], axis=-1).astype(np.uint8)
    res = Image.fromarray(out, mode="RGBA")

    # Step 5: Auto-crop to non-transparent bounding box with clean breathing room
    mask = alpha > 14
    ys, xs = np.where(mask)
    if len(xs) == 0 or len(ys) == 0:
        return res

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    crop = res.crop((x0, y0, x1, y1))

    # Add small 3% padding so glow/edges never touch texture borders
    cw, ch = crop.size
    pad = max(8, int(max(cw, ch) * 0.03))
    padded = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
    padded.paste(crop, (pad, pad))

    # Resize cleanly keeping aspect ratio with max dimension `max_dim`
    pw, ph = padded.size
    scale = min(1.0, max_dim / max(pw, ph))
    if scale < 1.0:
        nw, nh = max(1, int(round(pw * scale))), max(1, int(round(ph * scale)))
        padded = padded.resize((nw, nh), Image.Resampling.LANCZOS)

    return padded


def process_bg(src: Path, dst: Path, width: int = 1280, height: int = 720) -> None:
    im = Image.open(src).convert("RGB")
    im = im.resize((width, height), Image.Resampling.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, format="PNG", optimize=True)


def update_manifest(project_root: Path) -> int:
    manifest_path = project_root / "godot" / "assets" / "manifest.json"
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    assets = data.get("assets", {})
    updated = 0
    for key, entry in assets.items():
        rel = entry.get("file")
        if not rel:
            continue
        p = project_root / rel
        if p.exists():
            h = hashlib.sha256(p.read_bytes()).hexdigest()
            if entry.get("sha256") != h:
                entry["sha256"] = h
                updated += 1
    manifest_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return updated


def split_poses(src: Path, out_dir: Path, hero_id: str, key: str, clean_red_glow: bool = False, canvas_size: int = 512) -> list[Path]:
    """Split a 2x2 multi-pose sheet into 4 bottom-aligned transparent PNGs: idle, attack, cast, hurt."""
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    hw, hh = w // 2, h // 2
    quads = [
        ("idle", (0, 0, hw, hh)),
        ("attack", (hw, 0, w, hh)),
        ("cast", (0, hh, hw, h)),
        ("hurt", (hw, hh, w, h)),
    ]
    out_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []
    # First matte all 4 quadrants and find a consistent character scale so switching poses never jumps size
    matted: list[tuple[str, Image.Image]] = []
    max_h = 1
    for name, box in quads:
        cell = im.crop(box)
        spr = chroma_matting(cell, key, max_dim=canvas_size, clean_red_glow=clean_red_glow)
        matted.append((name, spr))
        max_h = max(max_h, spr.size[1])

    target_inner = int(canvas_size * 0.90)
    margin_bottom = int(canvas_size * 0.04)
    for name, spr in matted:
        sw, sh = spr.size
        # Scale uniformly relative to tallest pose (capped so wide poses fit horizontally too)
        scale = min(target_inner / max(1, max_h), target_inner / max(1, sw))
        nw, nh = max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))
        resized = spr.resize((nw, nh), Image.Resampling.LANCZOS)
        frame = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
        ox = (canvas_size - nw) // 2
        oy = max(0, canvas_size - margin_bottom - nh)
        frame.paste(resized, (ox, oy), resized)
        dst = out_dir / f"{hero_id}_{name}.png"
        frame.save(dst, format="PNG", optimize=True)
        print(f"pose saved: {dst} ({canvas_size}x{canvas_size}, content {nw}x{nh})")
        saved.append(dst)

    # Auto-register hero into godot/data/poses.json so multi-pose rendering activates with zero code changes
    poses_json = out_dir.parent.parent.parent.parent / "src" / "data" / "poses.json"
    if poses_json.exists() and hero_id:
        pdata = json.loads(poses_json.read_text(encoding="utf-8"))
        arr = pdata.setdefault("multiPoseHeroes", [])
        if hero_id not in arr:
            arr.append(hero_id)
            poses_json.write_text(json.dumps(pdata, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"registered {hero_id} into {poses_json}")
    return saved


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", type=Path)
    ap.add_argument("--dst", type=Path)
    ap.add_argument("--mode", choices=["sprite", "bg", "poses"], default="sprite")
    ap.add_argument("--hero-id", type=str, default="")
    ap.add_argument("--key", choices=["green", "magenta"], default="green")
    ap.add_argument("--max-dim", type=int, default=640)
    ap.add_argument("--clean-red-glow", action="store_true")
    ap.add_argument("--update-manifest", action="store_true")
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    args = ap.parse_args()

    if args.src and args.dst:
        if args.mode == "bg":
            process_bg(args.src, args.dst)
            print(f"bg saved: {args.dst}")
        elif args.mode == "poses":
            split_poses(args.src, args.dst, args.hero_id, args.key, args.clean_red_glow, args.max_dim)
        else:
            im = Image.open(args.src)
            out = chroma_matting(im, args.key, args.max_dim, args.clean_red_glow)
            args.dst.parent.mkdir(parents=True, exist_ok=True)
            out.save(args.dst, format="PNG", optimize=True)
            print(f"sprite saved: {args.dst} ({out.size[0]}x{out.size[1]})")

    if args.update_manifest:
        n = update_manifest(args.root)
        print(f"manifest updated: {n} hashes changed")


if __name__ == "__main__":
    main()
