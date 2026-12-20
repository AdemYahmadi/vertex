import os
import shutil
import subprocess
import tempfile
from typing import List, Optional, Tuple

OCR_LANGS = "deu+eng"
OCR_DPI = "96"
OCR_TIMEOUT_S = 300


class OcrUnavailable(Exception):
    pass


def tesseract_path() -> Optional[str]:
    return shutil.which("tesseract")


def jpeg_to_searchable_pdf(jpeg: bytes) -> Tuple[bytes, List[str]]:
    exe = tesseract_path()
    if exe is None:
        raise OcrUnavailable("Tesseract is not installed.")
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "page.jpg")
        base = os.path.join(tmp, "page")
        with open(src, "wb") as f:
            f.write(jpeg)
        result = subprocess.run(
            [exe, src, base, "-l", OCR_LANGS, "--dpi", OCR_DPI, "pdf"],
            capture_output=True,
            text=True,
            timeout=OCR_TIMEOUT_S,
        )
        out = base + ".pdf"
        message = result.stderr.strip().splitlines()
        missing = [line for line in message if "Failed loading language" in line]
        if result.returncode != 0 or not os.path.exists(out):
            if missing:
                raise OcrUnavailable(
                    f"Tesseract language data for '{OCR_LANGS}' is missing."
                )
            raise RuntimeError(message[-1] if message else "Tesseract failed.")
        with open(out, "rb") as f:
            return f.read(), missing
