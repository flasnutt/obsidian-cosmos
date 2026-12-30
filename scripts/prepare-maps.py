"""Turns NASA source maps into the compact set in assets/maps.

usage: python scripts/prepare-maps.py <folder with NASA-3D-Resources maps> <folder with the other maps> [names of maps to redo]

Many scientific maps use enhanced colour. They are toned down here to what a camera would record.
Areas no spacecraft has photographed are filled with mirrored terrain; the reports say so.
Needs Pillow and numpy. See assets/maps/CREDITS.md for the sources.
"""
import os
import site
import sys

sys.path.append(site.getusersitepackages())
import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = 200_000_000
FIRST, SECOND, *ONLY = sys.argv[1:]
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'maps')


def load(folder, name, width):
    if ONLY and not any(word in name.lower() for word in ONLY):
        return np.zeros((8, 16, 3), np.float32)
    image = Image.open(os.path.join(folder, name + '.jpg'))
    image.draft('RGB', (width * 2, width))
    return np.asarray(image.convert('RGB').resize((width, width // 2), Image.LANCZOS), np.float32) / 255


def luma(a):
    return a @ np.array([0.299, 0.587, 0.114], np.float32)


def tone(a, saturation=1.0, tint=(1, 1, 1), gain=1.0, gamma=1.0):
    grey = luma(a)[..., None]
    return np.clip(((grey + (a - grey) * saturation) * np.array(tint, np.float32) * gain), 0, 1) ** gamma


def ramp(a, stops):
    """Colours a black-and-white map: brightness 0..1 to colour."""
    value = luma(a)
    at = [s[0] for s in stops]
    return np.stack([np.interp(value, at, [s[1][c] for s in stops]) for c in range(3)], -1).astype(np.float32)


def fill(a, dark=0.035, size=88):
    if a.shape[1] < 64:
        return a
    """Covers areas no spacecraft has seen with patches of the body's own photographed ground."""
    value = np.asarray(Image.fromarray((luma(a) * 255).astype('uint8')).filter(ImageFilter.MedianFilter(9)), np.float32) / 255
    rows, columns = value.shape
    size = size * columns // 1024
    known = np.asarray(Image.fromarray(((value > dark) * 255).astype('uint8')).filter(ImageFilter.MinFilter(2 * (columns // 170) + 1)), np.float32) / 255
    rng = np.random.default_rng(5)
    # Whole patches of known ground, away from the stretched pole
    inside = np.asarray(Image.fromarray((known * 255).astype('uint8')).filter(ImageFilter.MinFilter(2 * (size // 2) + 1))) > 0
    inside[int(rows * 0.86):] = inside[:int(rows * 0.08)] = False
    ys, xs = np.nonzero(inside)
    r = size // 2
    y, x = np.mgrid[-r:r, -r:r] / r
    window = np.clip(1 - np.hypot(x, y), 0, 1)[..., None] ** 1.5 + 1e-6
    total, weight = np.zeros((rows + 3 * size, columns + 3 * size, 3), np.float32), np.zeros((rows + 3 * size, columns + 3 * size, 1), np.float32)
    level = a[ys, xs].mean(0)
    for cy in range(0, rows + r, r // 2):
        for cx in range(0, columns, r // 2):
            if known[min(cy, rows - 1), cx] > 0:
                continue
            pick = rng.integers(len(ys))
            patch = a[ys[pick] - r:ys[pick] + r, xs[pick] - r:xs[pick] + r]
            if patch.shape[:2] != (2 * r, 2 * r):
                continue
            patch = patch[:, ::rng.choice([-1, 1])] + (level - patch.mean((0, 1))) * 0.6
            strength = window * rng.uniform(0.2, 1) ** 2
            total[cy:cy + 2 * r, cx:cx + 2 * r] += patch * strength
            weight[cy:cy + 2 * r, cx:cx + 2 * r] += strength
    patches = np.where(weight > 1e-4, total / np.maximum(weight, 1e-4), level)[r:r + rows, r:r + columns]
    soft = np.asarray(Image.fromarray((known * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(columns / 130)), np.float32)[..., None] / 255
    soft = np.clip(soft * 2 - 1, 0, 1)
    return a * soft + patches * (1 - soft)


def save(name, a, quality):
    if ONLY and name not in ONLY:
        return
    path = os.path.join(OUT, name + '.webp')
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype('uint8')).save(path, quality=quality, method=6)
    print(f'{name:10} {a.shape[1]:5} {os.path.getsize(path) // 1024:5} KB')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    save('earth', tone(load(SECOND, 'earth', 4096), 0.92, gain=1.06), 74)
    night = load(SECOND, 'night', 2048)
    lights = np.clip((night[..., 0] - 0.16) * 1.5, 0, 1) ** 1.2
    save('night', np.repeat(lights[..., None], 3, 2), 60)
    save('moon', load(SECOND, 'moon', 2048), 80)
    save('moonheight', load(SECOND, 'moonheight', 1024), 82)
    mercury = load(FIRST, 'Mercury', 2048)
    save('mercury', tone(mercury, 0.06, (1.04, 1.0, 0.95), 0.95) * 0.75 + 0.05, 76)
    save('venus', tone(load(FIRST, 'Venus', 1440), 0.9), 70)
    save('mars', tone(load(FIRST, 'Mars', 1440), 0.66, (1.08, 0.94, 0.84), 1.02), 82)
    save('phobos', tone(load(FIRST, 'Mars - Phobos', 1024), 0, (1.0, 0.92, 0.84), 0.85), 66)
    save('deimos', tone(load(FIRST, 'Mars - Deimos', 1024), 0, (1.0, 0.92, 0.83), 0.85), 60)
    save('jupiter', tone(load(SECOND, 'jupiter', 3072), 1.05, (1.03, 1.0, 0.95)), 78)
    save('io', tone(fill(load(FIRST, 'Jupiter - Io (A)', 1440)), 0.72, (1.07, 0.97, 0.86)), 78)
    europa = [(0, (0.26, 0.15, 0.09)), (0.45, (0.55, 0.40, 0.29)), (0.72, (0.79, 0.72, 0.63)), (1, (0.95, 0.94, 0.91))]
    save('europa', ramp(load(FIRST, 'Jupiter - Europa', 1440), europa), 76)
    ganymede = [(0, (0.17, 0.14, 0.12)), (0.5, (0.45, 0.40, 0.35)), (1, (0.88, 0.85, 0.80))]
    save('ganymede', ramp(load(FIRST, 'Jupiter - Ganymede', 1440), ganymede), 74)
    callisto = [(0, (0.10, 0.085, 0.07)), (0.5, (0.33, 0.29, 0.24)), (0.82, (0.45, 0.40, 0.34)), (1, (0.62, 0.58, 0.52))]
    save('callisto', ramp(load(FIRST, 'Jupiter - Callisto', 1440), callisto), 72)
    save('saturn', tone(load(FIRST, 'Saturn', 720), 0.36, (1.04, 0.955, 0.90), 0.98), 84)
    for moon, saturation, gain in [('mimas', 0.14, 1.12), ('enceladus', 0.13, 1.42), ('tethys', 0.10, 1.22), ('dione', 0.10, 1.12), ('rhea', 0.10, 1.12), ('iapetus', 0.55, 1.0)]:
        save(moon, tone(load(SECOND, moon, 2048), saturation, gain=gain), 50)
    save('triton', tone(fill(load(SECOND, 'triton', 2048)), 0.30, (1.05, 0.99, 0.95), 1.05), 66)
    neptune = load(FIRST, 'Neptune', 720)
    neptune = neptune.mean((0, 1)) + (neptune - neptune.mean((0, 1))) * 0.42
    save('neptune', tone(neptune, 0.50, (0.88, 1.0, 1.10), 1.5), 86)
    for moon, tint in [('Ariel', (1.0, 0.97, 0.93)), ('Miranda', (1.0, 0.99, 0.97)), ('Umbriel', (0.96, 0.95, 0.95)), ('Titania', (1.0, 0.95, 0.90)), ('Oberon', (1.0, 0.94, 0.89))]:
        save(moon.lower(), tone(fill(load(FIRST, 'Uranus - ' + moon, 1024)), 0, tint), 62)
    save('pluto', tone(load(FIRST, 'Pluto', 720), 0.62), 86)
    save('charon', tone(load(FIRST, 'Pluto - Charon', 720), 0.55, gain=1.05), 86)
