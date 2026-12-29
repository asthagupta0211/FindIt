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
  "confidence": 0.0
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

    try:
        client = genai.Client(api_key=settings.google_api_key)
        response = client.models.generate_content(
            model=model_name,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=content_type),
                _ANALYSIS_PROMPT,
            ],
            config=types.GenerateContentConfig(temperature=0.1),
        )
    except Exception as exc:
        logger.error("Gemma 4 API call failed for model '%s': %s", model_name, exc)
        error_text = str(exc).lower()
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

    return _normalize_attributes(parsed, model_name=model_name)


_SUGGEST_QUESTIONS_PROMPT = """You are helping a college campus lost-and-found finder write ownership verification questions.
Based strictly on the PRIVATE IDENTIFYING DETAILS below, generate 2 to 3 concise, non-leading verification questions and short exact answers.

Rules:
- Do NOT reveal the answer inside the question.
- Do NOT ask obvious things visible in a public listing (like "what color is it?").
- Every answer must be a short 1-4 word phrase easy to match after lowercasing/trimming.
- Return ONLY a valid JSON object with no markdown fences:
{"questions": [{"prompt": "question text", "answer": "short answer"}]}
"""


def suggest_verification_questions_with_gemma(
    title: str,
    category: str,
    private_notes: str,
    public_description: str | None = None,
) -> tuple[str, list[dict[str, str]]]:
    """Generate human-reviewable ownership verification Q&A strictly using Gemma 4."""
    settings = get_settings()
    if not settings.gemma_configured:
        raise ServiceNotConfiguredError(
            "Google Gemma 4",
            "GOOGLE_API_KEY is not configured in backend/.env.",
        )

    model_name = settings.gemma_model_name.strip()
    if not model_name.lower().startswith("gemma"):
        raise AppError(
            f"GEMMA_MODEL_NAME must reference a Gemma model (got '{model_name}').",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_gemma_model",
        )

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise ServiceNotConfiguredError(
            "Google Gen AI SDK",
            "The 'google-genai' package is not installed.",
        ) from exc

    context = (
        f"Item title: {title}\n"
        f"Category: {category}\n"
        f"Public description: {public_description or 'none'}\n"
        f"PRIVATE IDENTIFYING DETAILS: {private_notes}\n"
    )
    try:
        client = genai.Client(api_key=settings.google_api_key)
        response = client.models.generate_content(
            model=model_name,
            contents=[_SUGGEST_QUESTIONS_PROMPT, context],
            config=types.GenerateContentConfig(temperature=0.2),
        )
    except Exception as exc:
        logger.error("Gemma 4 question suggestion failed for '%s': %s", model_name, exc)
        raise AppError(
            f"Gemma 4 could not suggest questions: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="gemma_suggest_failed",
        ) from exc

    raw_text = getattr(response, "text", None) or ""
    if not raw_text.strip():
        raise AppError(
            "Gemma 4 returned an empty response.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="gemma_empty_response",
        )

    try:
        parsed = _extract_json_object(raw_text)
        raw_q = parsed.get("questions") or []
        results: list[dict[str, str]] = []
        for item in raw_q[:3]:
            if not isinstance(item, dict):
                continue
            prompt = str(item.get("prompt") or "").strip()
            answer = str(item.get("answer") or "").strip()
            if len(prompt) >= 5 and answer:
                results.append({"prompt": prompt[:240], "answer": answer[:160]})
    except Exception as exc:
        raise AppError(
            "Gemma 4 did not return valid JSON questions. Please write them manually.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="gemma_invalid_json",
        ) from exc

    if not results:
        raise AppError(
            "Gemma 4 could not derive clear questions from those private notes. Add more specific details.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code="gemma_no_questions",
        )
    return model_name, results
