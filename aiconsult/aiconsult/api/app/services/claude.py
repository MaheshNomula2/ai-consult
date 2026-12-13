from __future__ import annotations
import os
import httpx


class ClaudeUnavailable(RuntimeError):
    pass


async def complete_claude(system: str, user: str, *, max_tokens: int = 900) -> str | None:
    """Use Claude only when explicitly configured; never expose the key to the browser."""
    key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    if not key:
        return None
    model = os.getenv("CLAUDE_MODEL", "claude-3-5-sonnet-latest")
    headers = {"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"}
    body = {"model": model, "max_tokens": max_tokens, "system": system, "messages": [{"role": "user", "content": user}]}
    async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=5.0)) as client:
        response = await client.post("https://api.anthropic.com/v1/messages", headers=headers, json=body)
    if response.status_code == 429 or response.status_code >= 500:
        raise ClaudeUnavailable(f"Claude temporarily unavailable ({response.status_code}); retry later.")
    if response.is_error:
        # Avoid returning provider response details which may contain configuration metadata.
        raise ClaudeUnavailable(f"Claude request failed ({response.status_code}); verify model and API configuration.")
    data = response.json()
    return "\n".join(part.get("text", "") for part in data.get("content", []) if part.get("type") == "text").strip() or None
