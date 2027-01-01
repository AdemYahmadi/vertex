import cv2
import numpy as np


def _trim_background(
    image: np.ndarray,
    paper_v: int = 150,
    paper_s: int = 65,
    need: float = 0.55,
    max_frac: float = 0.15,
) -> np.ndarray:
    H, S, V = cv2.split(cv2.cvtColor(image, cv2.COLOR_BGR2HSV))
    del H
    paper = ((V > paper_v) & (S < paper_s)).astype(np.float32)
    col, row = paper.mean(axis=0), paper.mean(axis=1)
    h, w = image.shape[:2]

    def first(arr, limit):
        for i, val in enumerate(arr):
            if val >= need:
                return i
            if i >= limit:
                break
        return 0

    left = first(col, int(w * max_frac))
    right = first(col[::-1], int(w * max_frac))
    top = first(row, int(h * max_frac))
    bottom = first(row[::-1], int(h * max_frac))
    return image[top : h - bottom, left : w - right]


BLACK, WHITE, FLOOR = 55.0, 215.0, 22.0
INK_GAMMA = 2.5
COLOR_WHITE, COLOR_GAMMA = 210.0, 1.2
COLOR_GAIN = 1.6
COOL_SHADE = 0.25
TARGET_SIDE = 3500
DETAIL = 0.25
STROKE = 0.2


def _flatten_illumination(image: np.ndarray) -> np.ndarray:
    h, w = image.shape[:2]
    small = cv2.resize(image, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    bg = cv2.medianBlur(cv2.dilate(small, kernel), 21)
    bg = cv2.resize(bg, (w, h))
    return cv2.divide(image, bg, scale=255)


def _smoothstep(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    u = np.clip((x - lo) / (hi - lo), 0, 1)
    return u * u * (3 - 2 * u)


def _tone(image: np.ndarray) -> np.ndarray:
    x = image.astype(np.float32)
    luma = x @ np.array([0.114, 0.587, 0.299], dtype=np.float32)
    peak = x.max(axis=2)
    chroma = peak - x.min(axis=2)

    u = np.clip((luma - BLACK) / (WHITE - BLACK), 0, 1)
    grey = np.where(u >= 1, 255, FLOOR + (255 - FLOOR) * u**INK_GAMMA)
    out = grey[:, :, None] + (x - luma[:, :, None])

    value = 255 * np.clip(peak / COLOR_WHITE, 0, 1) ** COLOR_GAMMA
    cool = np.clip((peak - x[:, :, 2]) / 60, 0, 1)
    value *= 1 - COOL_SHADE * cool
    colored = value[:, :, None] - (peak[:, :, None] - x) * COLOR_GAIN

    mix = (_smoothstep(chroma, 20, 60) * (1 - _smoothstep(luma, 180, WHITE)))[:, :, None]
    out += (colored - out) * mix
    out[(luma >= WHITE) & (chroma < 60)] = 255
    return np.clip(out, 0, 255).astype(np.uint8)


def enhance_document(image: np.ndarray, trim: bool = True) -> np.ndarray:
    if len(image.shape) != 3:
        raise ValueError("This function requires a color BGR image.")
    if trim:
        image = _trim_background(image)

    flat = _flatten_illumination(image)

    scale = min(2.0, max(1.0, TARGET_SIDE / max(flat.shape[:2])))
    if scale > 1:
        flat = cv2.resize(flat, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    sigma = max(flat.shape[:2]) / 1450

    ycc = cv2.cvtColor(flat, cv2.COLOR_BGR2YCrCb)
    del flat
    ycc[:, :, 1:] = cv2.GaussianBlur(ycc[:, :, 1:], (0, 0), sigma * 1.25)
    y = ycc[:, :, 0]
    ycc[:, :, 0] = cv2.addWeighted(
        y, 1 + DETAIL, cv2.GaussianBlur(y, (0, 0), sigma), -DETAIL, 0
    )
    y = ycc[:, :, 0]
    bold = cv2.erode(y, np.ones((3, 3), np.uint8))
    ycc[:, :, 0] = cv2.addWeighted(y, 1 - STROKE, bold, STROKE, 0)
    del bold
    flat = cv2.cvtColor(ycc, cv2.COLOR_YCrCb2BGR)
    del ycc, y

    out = np.empty_like(flat)
    for y in range(0, flat.shape[0], 256):
        out[y : y + 256] = _tone(flat[y : y + 256])
    del flat

    return out
