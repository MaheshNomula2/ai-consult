from __future__ import annotations
import base64
import os
import re
import urllib.error
import urllib.request
from urllib.parse import urlparse
import httpx

ALLOWED_IMAGE_HOST = "brilliantdirectories.com"
MAX_IMAGE_BYTES = 5_000_000

def describe_image_reference(reference: str) -> str | None:
    """Optionally summarize a screenshot. Requires explicit env opt-in and a valid Claude key."""
    if os.getenv("ENABLE_IMAGE_CAPTIONS", "false").lower() != "true" or not os.getenv("ANTHROPIC_API_KEY"):
        return None
    match = re.search(r"URL:\s*(https://\S+)", reference)
    if not match:
        return None
    url = match.group(1).rstrip("),.;")
    parsed = urlparse(url)
    if parsed.scheme != "https" or not (parsed.hostname == ALLOWED_IMAGE_HOST or (parsed.hostname or "").endswith("." + ALLOWED_IMAGE_HOST)):
        return None
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "AI-Tech-Consultant-Capstone/1.0", "Accept": "image/png,image/jpeg,image/webp"})
        with urllib.request.urlopen(request, timeout=12) as response:
            final = urlparse(response.geturl())
            content_type = response.headers.get_content_type()
            if not (final.hostname == ALLOWED_IMAGE_HOST or (final.hostname or "").endswith("." + ALLOWED_IMAGE_HOST)):
                return None
            if content_type not in {"image/png", "image/jpeg", "image/webp"}:
                return None
            content = response.read(MAX_IMAGE_BYTES + 1)
        if len(content) > MAX_IMAGE_BYTES:
            return None
        media_type = content_type
        alt_context = reference[:800]
        model = os.getenv("CLAUDE_MODEL", "claude-3-5-sonnet-latest")
        body = {"model": model, "max_tokens": 180, "system": "Describe only visible UI labels and controls that are clearly legible. Do not infer behavior. Mark ambiguity explicitly.", "messages": [{"role": "user", "content": [{"type": "text", "text": f"Nearby article context: {alt_context}\nGive a concise, uncertainty-aware caption."}, {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": base64.b64encode(content).decode("ascii")}}]}]}
        headers = {"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01", "content-type": "application/json"}
        response = httpx.post("https://api.anthropic.com/v1/messages", headers=headers, json=body, timeout=25)
        if response.is_error:
            return None
        return " ".join(part.get("text", "") for part in response.json().get("content", []) if part.get("type") == "text").strip() or None
    except (urllib.error.URLError, TimeoutError, OSError, httpx.HTTPError, ValueError, KeyError):
        return None
