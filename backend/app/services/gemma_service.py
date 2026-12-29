"""Google Gemma 4 image understanding service (Phase 3).

Uses only the officially configured Gemma 4 model endpoint via Google Gen AI SDK.
Never silently substitutes Gemini models for Gemma 4.
"""

import json
import re
from typing import Any

from fastapi import status

from app.core.config import get_settings
from app.core.exceptions import AppError, ServiceNotConfiguredError
from app.core.logging import get_logger
from app.schemas.items import ExtractedItemAttributes

logger = get_logger(__name__)

ALLOWED_CATEGORIES = {
    "electronics",
    "wallet",
    "keys",
    "id_card",
    "bag",
    "bottle",
    "clothing",
    "books",
    "accessories",
    "other",
    "unknown",
}

_ANALYSIS_PROMPT = """You are analyzing a photograph of a lost-and-found campus item.
Return ONLY a single valid JSON object with NO markdown fences and NO extra commentary.

Rules:
- Do NOT invent or guess hidden facts, brands, text, or ownership info.
- If any attribute is not clearly visible or uncertain, set it to "unknown" (or [] for lists).
- Keep descriptions objective and concise.
- Use one of these categories: electronics, wallet, keys, id_card, bag, bottle, clothing, books, accessories, other, unknown.

Required JSON schema:
{
  "category": "string",
  "title_suggestion": "short descriptive title or unknown",
  "colors": ["list of clearly visible color names"],
  "brand": "brand name if clearly legible, else unknown",
  "shape": "short shape description or unknown",
  "material": "apparent material or unknown",
  "visible_text": "short readable text visible on item (avoid sensitive ID numbers), else unknown",
  "distinguishing_marks": ["visible stickers, scratches, tags, patterns, etc."],
  "summary": "one short neutral sentence describing the item",
  "confidence": 0.0,
  "suggested_questions": ["2 to 3 short private verification questions the finder can ask the real owner to prove ownership — NEVER give away the answer inside the question"],
  "privacy_warning": "short warning string if sensitive personal info is clearly visible (phone number, email, ID/roll number, bank/card number), else null"
}"""


def get_gemma_status() -> dict[str, object]:
    """Report configuration status for the Gemma 4 integration."""
    settings = get_settings()
    return {
        "configured": settings.gemma_configured,
        "model": settings.gemma_model_name,
        "fallback_enabled": False,
        "note": (
            f"Configured to use Gemma model '{settings.gemma_model_name}'."
            if settings.gemma_configured
            else "GOOGLE_API_KEY is not set in backend/.env."
        ),
    }


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Parse JSON returned by Gemma 4, tolerating optional markdown code fences."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    else:
        brace_match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(0)

    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Model output JSON must be an object.")
    return parsed


def _normalize_attributes(parsed: dict[str, Any], model_name: str) -> ExtractedItemAttributes:
    category = str(parsed.get("category") or "unknown").strip().lower()
    if category not in ALLOWED_CATEGORIES:
        category = "other" if category not in ("", "unknown", "none") else "unknown"

    colors_raw = parsed.get("colors")
    colors = (
        [str(c).strip().lower() for c in colors_raw if str(c).strip()]
        if isinstance(colors_raw, list)
        else []
    )

    marks_raw = parsed.get("distinguishing_marks")
    marks = (
        [str(m).strip() for m in marks_raw if str(m).strip()]
        if isinstance(marks_raw, list)
        else []
    )

    def _clean_str(val: Any) -> str:
        s = str(val).strip() if val is not None else ""
        return s if s else "unknown"

    confidence_val = parsed.get("confidence")
    confidence: float | None = None
    if isinstance(confidence_val, (int, float)):
        confidence = max(0.0, min(1.0, float(confidence_val)))

    suggested_raw = parsed.get("suggested_questions")
    suggested_questions = (
        [str(q).strip() for q in suggested_raw if isinstance(q, str) and len(q.strip()) >= 5][:3]
        if isinstance(suggested_raw, list)
        else []
    )

    privacy_raw = parsed.get("privacy_warning")
    privacy_warning = (
        str(privacy_raw).strip()
        if isinstance(privacy_raw, str)
        and privacy_raw.strip().lower() not in ("", "null", "none", "unknown", "n/a")
        else None
    )

    title_raw = _clean_str(parsed.get("title_suggestion"))

    return ExtractedItemAttributes(
        model_name=model_name,
        category=category,
        title_suggestion=None if title_raw.lower() == "unknown" else title_raw,
        colors=colors,
        brand=_clean_str(parsed.get("brand")),
        shape=_clean_str(parsed.get("shape")),
        material=_clean_str(parsed.get("material")),
        visible_text=_clean_str(parsed.get("visible_text")),
        distinguishing_marks=marks,
        summary=_clean_str(parsed.get("summary")),
        confidence=confidence,
        suggested_questions=suggested_questions,
        privacy_warning=privacy_warning,
        raw_attributes=parsed,
    )


def analyze_item_image_with_gemma(image_bytes: bytes, content_type: str) -> ExtractedItemAttributes:
    """Analyze an uploaded item photograph using the configured Google Gemma 4 model."""
    settings = get_settings()
    if not settings.gemma_configured:
        raise ServiceNotConfiguredError(
            "Google Gemma 4",
            "GOOGLE_API_KEY is not configured in backend/.env. Add a valid Google AI Studio API key to enable Gemma 4 image analysis.",
        )

    model_name = settings.gemma_model_name.strip()
    # Explicitly prevent silent substitution with Gemini models
    if not model_name.lower().startswith("gemma"):
        raise AppError(
            f"GEMMA_MODEL_NAME must reference a Gemma model (got '{model_name}'). Silent substitution with Gemini is disabled.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_gemma_model",
        )

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise ServiceNotConfiguredError(
            "Google Gen AI SDK",
            "The 'google-genai' package is not installed. Run 'pip install -r requirements.txt' in backend/.",
        ) from exc

    # Prefer gemma-4-26b-a4b-it first (fast MoE Gemma 4 model, avoids 31b 503 timeouts);
    # fall back only to other Gemma 4 models — NEVER Gemini.
    candidate_models = ["gemma-4-26b-a4b-it"]
    if model_name not in candidate_models:
        candidate_models.append(model_name)
    for alt in ("gemma-4-31b-it",):
        if alt not in candidate_models:
            candidate_models.append(alt)

    client = genai.Client(api_key=settings.google_api_key)
    response = None
    used_model = model_name
    last_exc: Exception | None = None

    for candidate in candidate_models:
        try:
            response = client.models.generate_content(
                model=candidate,
                contents=[
                    types.Part.from_bytes(data=image_bytes, mime_type=content_type),
                    _ANALYSIS_PROMPT,
                ],
                config=types.GenerateContentConfig(temperature=0.1),
            )
            used_model = candidate
            break
        except Exception as exc:
            last_exc = exc
            logger.warning("Gemma 4 call failed (model=%s): %s", candidate, exc)
            continue

    if response is None:
        exc = last_exc or RuntimeError("Unknown Gemma 4 error")
        error_text = str(exc).lower()
        if "503" in error_text or "unavailable" in error_text or "high demand" in error_text:
            raise AppError(
                "Google Gemma 4 is temporarily busy (high demand, HTTP 503). "
                "Please click 'Analyze with Gemma 4' again in a few seconds, or fill in the fields manually to publish right away.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                code="gemma_overloaded",
            ) from exc
        if "not found" in error_text or "unsupported" in error_text or "404" in error_text:
            raise AppError(
                f"The configured Gemma 4 model '{model_name}' is not available on this API endpoint. "
                "Verify which Gemma 4 model ID is enabled for your Google AI Studio key and update GEMMA_MODEL_NAME in backend/.env.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                code="gemma_model_unavailable",
            ) from exc
        raise AppError(
            f"Gemma 4 image analysis failed: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="gemma_analysis_failed",
        ) from exc

    raw_text = getattr(response, "text", None) or ""
    if not raw_text.strip():
        raise AppError(
            "Gemma 4 returned an empty response for this image.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="gemma_empty_response",
        )

    try:
        parsed = _extract_json_object(raw_text)
    except Exception as exc:
        logger.warning("Could not parse Gemma 4 JSON response: %s | raw=%r", exc, raw_text[:400])
        raise AppError(
            "Gemma 4 did not return valid structured JSON. Please retry or enter attributes manually.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="gemma_invalid_json",
        ) from exc

    return _normalize_attributes(parsed, model_name=used_model)
