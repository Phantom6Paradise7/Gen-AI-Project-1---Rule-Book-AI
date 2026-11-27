"""Google Gemini API wrapper using the official google-genai SDK."""

from __future__ import annotations

import logging
import time
from typing import Sequence

import numpy as np
from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from config import settings

logger = logging.getLogger("rulebook_ai.gemini")


class GeminiServiceError(Exception):
    """Sanitized exception for Gemini API failures (never exposes secrets)."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


class GeminiService:
    """Encapsulates text generation and embedding calls to Google Gemini."""

    def __init__(self) -> None:
        self._client: genai.Client | None = None
        self._primary_cooldown_until: float = 0.0

    def _get_client(self) -> genai.Client:
        api_key = settings.GEMINI_API_KEY
        if not api_key or api_key == "YOUR_GEMINI_API_KEY":
            raise GeminiServiceError(
                "GEMINI_API_KEY is not configured. Please set a valid key in the .env file.",
                status_code=503,
            )
        if self._client is None:
            self._client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(
                    timeout=settings.GEMINI_TIMEOUT_MS,
                    retry_options=types.HttpRetryOptions(
                        attempts=1,
                    ),
                ),
            )
        return self._client

    def is_configured(self) -> bool:
        """Return True if a non-placeholder GEMINI_API_KEY is set."""
        key = settings.GEMINI_API_KEY
        return bool(key and key != "YOUR_GEMINI_API_KEY")

    def _translate_api_error(self, exc: Exception) -> GeminiServiceError:
        """Convert SDK/network errors into safe user-facing errors without leaking credentials."""
        msg = str(exc)
        if settings.GEMINI_API_KEY:
            msg = msg.replace(settings.GEMINI_API_KEY, "[REDACTED]")

        lower = msg.lower()
        if isinstance(exc, TimeoutError) or "timeout" in lower or "timed out" in lower:
            return GeminiServiceError(
                "The Gemini API request timed out. Please try again with a shorter query or fewer documents.",
                status_code=504,
            )

        if "503" in lower or "service_unavailable" in lower or "high demand" in lower:
            return GeminiServiceError(
                "The Gemini model is temporarily experiencing high demand. Please try again in a moment.",
                status_code=503,
            )

        if "429" in lower or "rate limit" in lower or "resource_exhausted" in lower or "quota" in lower:
            return GeminiServiceError(
                "Gemini API rate limit or quota exceeded. Please wait a moment and try again.",
                status_code=429,
            )

        if "401" in lower or "403" in lower or "api_key" in lower or "unauthenticated" in lower:
            return GeminiServiceError(
                "Gemini API authentication failed. Please check your GEMINI_API_KEY in .env.",
                status_code=401,
            )

        if isinstance(exc, genai_errors.APIError):
            code = getattr(exc, "code", None) or 502
            if code == 429 or "resource_exhausted" in lower or "quota" in lower or "rate" in lower:
                return GeminiServiceError(
                    "Gemini API rate limit or quota exceeded. Please wait a moment and try again.",
                    status_code=429,
                )
            if code in (401, 403) or "api_key" in lower or "permission" in lower or "unauthenticated" in lower:
                return GeminiServiceError(
                    "Gemini API authentication failed. Please check your GEMINI_API_KEY in .env.",
                    status_code=401,
                )
            if code == 400:
                return GeminiServiceError(
                    f"Gemini API rejected the request: {msg[:240]}",
                    status_code=400,
                )
            return GeminiServiceError(
                f"Gemini API error (status {code}): {msg[:240]}",
                status_code=502,
            )

        logger.exception("Unexpected Gemini service failure")
        return GeminiServiceError(f"AI service unavailable: {msg[:240]}", status_code=502)

    def embed_texts(
        self,
        texts: Sequence[str],
        task_type: str = "RETRIEVAL_DOCUMENT",
        batch_size: int = 32,
    ) -> list[list[float]]:
        """Generate L2-normalized embeddings for a sequence of text chunks."""
        if not texts:
            return []

        client = self._get_client()
        vectors: list[list[float]] = []

        for start in range(0, len(texts), batch_size):
            batch = list(texts[start : start + batch_size])
            try:
                response = client.models.embed_content(
                    model=settings.GEMINI_EMBEDDING_MODEL,
                    contents=batch,
                    config=types.EmbedContentConfig(
                        task_type=task_type,
                        output_dimensionality=settings.EMBEDDING_DIMENSION,
                    ),
                )
            except Exception as exc:
                raise self._translate_api_error(exc) from exc

            if not response.embeddings:
                raise GeminiServiceError("Gemini returned empty embeddings.", status_code=502)

            for item in response.embeddings:
                vec = np.asarray(item.values, dtype=np.float32)
                norm = float(np.linalg.norm(vec))
                if norm > 0:
                    vec = vec / norm
                vectors.append(vec.tolist())

        return vectors

    def embed_query(self, query: str) -> list[float]:
        """Generate an L2-normalized retrieval query embedding."""
        results = self.embed_texts([query], task_type="RETRIEVAL_QUERY", batch_size=1)
        return results[0]

    def generate_response(
        self,
        system_instruction: str,
        prompt: str,
        temperature: float = 0.2,
    ) -> str:
        """Generate a response using the official Gemini Interactions API."""
        client = self._get_client()
        has_fallback = bool(
            settings.GEMINI_FALLBACK_MODEL and settings.GEMINI_FALLBACK_MODEL != settings.GEMINI_MODEL
        )
        if has_fallback and time.monotonic() < self._primary_cooldown_until:
            models_to_try = [settings.GEMINI_FALLBACK_MODEL, settings.GEMINI_MODEL]
        elif has_fallback:
            models_to_try = [settings.GEMINI_MODEL, settings.GEMINI_FALLBACK_MODEL]
        else:
            models_to_try = [settings.GEMINI_MODEL]

        last_error: GeminiServiceError | None = None
        for idx, model_name in enumerate(models_to_try):
            for attempt in range(3):
                try:
                    interaction = client.interactions.create(
                        model=model_name,
                        input=prompt,
                        system_instruction=system_instruction,
                        generation_config={
                            "temperature": temperature,
                        },
                        store=False,
                    )
                    text = (interaction.output_text or "").strip()
                    if not text:
                        raise GeminiServiceError(
                            "Gemini returned an empty response. Please rephrase your question and try again.",
                            status_code=502,
                        )
                    return text
                except GeminiServiceError as exc:
                    last_error = exc
                    break
                except Exception as exc:
                    translated = self._translate_api_error(exc)
                    last_error = translated
                    if translated.status_code == 503 and attempt < 2:
                        delay = 1.5 * (attempt + 1)
                        logger.warning(
                            "Model '%s' returned 503 (attempt %d/3); retrying in %.1fs",
                            model_name,
                            attempt + 1,
                            delay,
                        )
                        time.sleep(delay)
                        continue
                    if translated.status_code in (503, 429) and idx + 1 < len(models_to_try):
                        if model_name == settings.GEMINI_MODEL:
                            self._primary_cooldown_until = time.monotonic() + 300.0
                        logger.warning(
                            "Model '%s' unavailable (%s); falling back to '%s'",
                            model_name,
                            translated.status_code,
                            models_to_try[idx + 1],
                        )
                        break
                    raise translated from exc

        assert last_error is not None
        raise last_error


gemini_service = GeminiService()
