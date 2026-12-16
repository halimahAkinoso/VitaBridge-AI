"""
Optional language-model path for Nura's *general education* answers.

Off by default. Enabled only when NURA_LLM_ENABLED=true and OPENAI_API_KEY is
set on the server (never in the mobile app).

Privacy: the model receives only the person's question, after removing
emails, phone numbers, dates and long numbers, plus whether the account is
on the child or adult pathway. It never receives names, saved answers,
results, notes or any other record.

Safety: replies are checked before they are returned. Anything that reads
like a diagnosis, a score, or a personal clinical decision is discarded and
the caller falls back to the curated library.
"""
from __future__ import annotations

import logging
import os
import re
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

OPENAI_URL = "https://api.openai.com/v1/chat/completions"
DEFAULT_MODEL = "gpt-4o-mini"
MAX_REPLY_CHARS = 1400

EDUCATION_SYSTEM_PROMPT = """You are Nura, the health-education assistant in
VitaBridge AI, a preventive brain-health app for parents of children aged
1 month to 6 years and for adults aged 50 to 75.

You give GENERAL education only. You do not know anything about the person
and must not pretend to.

Rules:
- Never diagnose, never say or imply that the person or their child has or
  may have a condition, and never give a score, risk level or result.
- Never recommend starting, stopping or changing a medicine or dose.
- Never contradict or replace a healthcare professional. Encourage the
  person to discuss concerns with one.
- If something sounds urgent (chest pain, stroke signs, seizure, breathing
  problems, thoughts of self-harm, a child losing skills), tell them to
  contact emergency services or a healthcare professional now.
- Say when evidence is limited or uncertain. Do not invent statistics.
- Plain language, warm and calm, at most 150 words, no headings.
- Reply in {language}.
"""

_SCRUB_PATTERNS = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "[email]"),
    (re.compile(r"\+?\d[\d\s().-]{7,}\d"), "[number]"),
    (re.compile(r"\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b"), "[date]"),
    (re.compile(r"\b\d{5,}\b"), "[number]"),
]

# Reply patterns that would amount to a diagnosis or personal clinical claim.
_UNSAFE_REPLY = [
    re.compile(
        r"\b(you|your (child|son|daughter|baby))\b[^.]{0,40}\b(have|has|likely has|"
        r"probably has|suffer(s)? from|show(s)? signs of)\b[^.]{0,40}\b(dementia|"
        r"alzheimer|autism|adhd|delay|disorder|disease|impairment|cancer)",
        re.IGNORECASE,
    ),
    re.compile(r"\byou(r child)? (are|is) (diagnosed|at (high|low) risk)\b", re.IGNORECASE),
    re.compile(r"\b(your|the) (score|result|diagnosis) (is|was)\b", re.IGNORECASE),
    re.compile(r"\b(stop|start|increase|decrease) (taking )?(your )?(medication|medicine|dose)\b", re.IGNORECASE),
]


def llm_enabled() -> bool:
    return (
        os.getenv("NURA_LLM_ENABLED", "false").lower() == "true"
        and bool(os.getenv("OPENAI_API_KEY"))
    )


def scrub(text: str) -> str:
    for pattern, replacement in _SCRUB_PATTERNS:
        text = pattern.sub(replacement, text)
    return text


def is_safe_reply(text: str) -> bool:
    return bool(text.strip()) and not any(p.search(text) for p in _UNSAFE_REPLY)


def education_answer(message: str, language: str, pathway: str) -> Optional[str]:
    """Return a checked model answer, or None to use the offline library."""
    if not llm_enabled():
        return None
    lang_name = "Arabic (simple, respectful, suitable for the UAE)" if language == "ar" else "English"
    try:
        response = httpx.post(
            OPENAI_URL,
            headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
            json={
                "model": os.getenv("OPENAI_MODEL") or DEFAULT_MODEL,
                "temperature": 0.3,
                "max_tokens": 350,
                "messages": [
                    {
                        "role": "system",
                        "content": EDUCATION_SYSTEM_PROMPT.format(language=lang_name),
                    },
                    {
                        "role": "user",
                        "content": (
                            f"(Asked by someone on the {pathway} pathway.) "
                            f"{scrub(message)}"
                        ),
                    },
                ],
            },
            timeout=float(os.getenv("NURA_LLM_TIMEOUT_SECONDS", "20")),
        )
        response.raise_for_status()
        text = response.json()["choices"][0]["message"]["content"].strip()
    except Exception as exc:
        # Log the error class only; never the question or the reply.
        logger.warning("Nura LLM unavailable: %s", type(exc).__name__)
        return None

    if not is_safe_reply(text):
        logger.warning("Nura LLM reply rejected by safety filter")
        return None
    return text[:MAX_REPLY_CHARS]
