"""10-scenario AI & grounding benchmark suite matching Round 1 PRD targets."""

import json

import httpx
import pytest

from app.config import get_settings
from app.schemas.brief import ItemStatus
from app.services.analyzer import analyze_client_message


def _assert_grounding_invariants(result, raw_text: str) -> None:
    """Assert 100% verbatim quotes on Confirmed/Unclear and non-empty To be confirmed defaults."""
    for finding in result.findings:
        if finding.status in (ItemStatus.CONFIRMED, ItemStatus.UNCLEAR):
            assert finding.quote_span is not None, f"Missing quote_span on {finding.id}"
            extracted = raw_text[finding.quote_span.start_char : finding.quote_span.end_char]
            assert extracted == finding.quote_span.quote
        else:
            assert finding.quote_span is None

    assert result.meta.analysis_ms < 6000


@pytest.mark.asyncio
async def test_benchmark_10_scenarios_grounding_and_fallback(monkeypatch):
    # 1. Minimal 5-word request
    r1 = await analyze_client_message("Build a modern website quickly.")
    _assert_grounding_invariants(r1, "Build a modern website quickly.")
    assert r1.draft_brief.pages == "To be confirmed"
    assert r1.draft_brief.timeline == "To be confirmed"

    # 2. Messy 4,500+ char email forward with header dates
    long_body = (
        "From: sarah@acme.io\nSent: 2026-01-05\nSubject: Re: Website\n\n"
        + ("Please review our notes below. " * 140)
        + "\nWe need a 5-page website with a contact form and Stripe checkout. Budget is $4,000."
    )
    r2 = await analyze_client_message(long_body)
    _assert_grounding_invariants(r2, long_body)
    assert r2.draft_brief.pages == "5 pages"
    assert r2.draft_brief.budget == "$4,000"

    # 3. Conflicting deadlines
    conflict_text = "We need a website by May 10, actually June 20 is better for launch."
    r3 = await analyze_client_message(conflict_text)
    _assert_grounding_invariants(r3, conflict_text)
    assert any(f.label == "Conflicting deadlines" and f.status == ItemStatus.UNCLEAR for f in r3.findings)

    # 4. Smart quotes, em-dashes & emojis
    emoji_text = "Hey 👋 we want a \u201cclean\u201d landing page\u2014ASAP!"
    r4 = await analyze_client_message(emoji_text)
    _assert_grounding_invariants(r4, emoji_text)
    assert r4.draft_brief.core_deliverable == "Landing page"

    # 5. Non-web branding/design brief (logo, poster, icon -> must NOT ask for page_count or hosting)
    brand_text = "Design a modern logo and poster in SVG and PDF for our coffee event quickly."
    r5 = await analyze_client_message(brand_text)
    _assert_grounding_invariants(r5, brand_text)
    assert r5.draft_brief.scope_type.value == "brand_design"
    brand_field_keys = {sf.key for sf in r5.draft_brief.scoped_fields}
    assert "page_count" not in brand_field_keys
    assert "hosting_domain" not in brand_field_keys
    assert "formats_dimensions" in brand_field_keys
    assert any(sf.key == "formats_dimensions" and "SVG" in sf.value for sf in r5.draft_brief.scoped_fields)

    # 5b. Icon set brief -> brand_design, no page_count
    icon_text = "Create a minimal icon set for our finance dashboard."
    r5b = await analyze_client_message(icon_text)
    _assert_grounding_invariants(r5b, icon_text)
    assert r5b.draft_brief.scope_type.value == "brand_design"
    assert all(f.field_key != "page_count" for f in r5b.findings)

    # 5c. CLI / software tool (not a website!) -> app_or_tool, asks workflows & platform, NOT page_count
    tool_text = "Build a fast CLI tool for macOS to rename invoice PDFs."
    r5c = await analyze_client_message(tool_text)
    _assert_grounding_invariants(r5c, tool_text)
    assert r5c.draft_brief.scope_type.value == "app_or_tool"
    tool_field_keys = {sf.key for sf in r5c.draft_brief.scoped_fields}
    assert "page_count" not in tool_field_keys
    assert "workflows_screens" in tool_field_keys
    assert "platform_deployment" in tool_field_keys

    # 5d. Automation / bot -> automation
    auto_text = "Need a Slack bot automation to sync daily invoices into Notion."
    r5d = await analyze_client_message(auto_text)
    _assert_grounding_invariants(r5d, auto_text)
    assert r5d.draft_brief.scope_type.value == "automation"
    auto_field_keys = {sf.key for sf in r5d.draft_brief.scoped_fields}
    assert "triggers_inputs" in auto_field_keys
    assert "page_count" not in auto_field_keys

    # 6. Simulated OpenRouter 500 error triggers clean fallback
    monkeypatch.setenv("LLM_API_KEY", "test-key")
    get_settings.cache_clear()

    def failing_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "upstream down"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(failing_handler)) as client:
        r6 = await analyze_client_message("Build a web app with login.", http_client=client)
        _assert_grounding_invariants(r6, "Build a web app with login.")
        assert r6.meta.used_fallback is True
        assert r6.draft_brief.core_deliverable == "Web application"

    # 7. OpenRouter case-normalization & field_key alias canonicalization
    def alias_handler(request: httpx.Request) -> httpx.Response:
        payload = {
            "items": [
                {
                    "dimension": "DELIVERABLES",
                    "field_key": "pages",
                    "label": "Pages",
                    "summary": "8 pages",
                    "status": "Confirmed",
                    "verbatim_quote": "8 pages",
                },
                {
                    "dimension": "DATES",
                    "field_key": "deadline",
                    "label": "Deadline",
                    "summary": "July 1",
                    "status": "CONFIRMED",
                    "verbatim_quote": "July 1",
                },
            ],
            "suggested_questions": [],
        }
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(payload)}}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(alias_handler)) as client:
        raw_ok = "Build an 8 pages website by July 1."
        r7 = await analyze_client_message(raw_ok, http_client=client)
        _assert_grounding_invariants(r7, raw_ok)
        assert r7.meta.used_fallback is False
        assert r7.draft_brief.pages == "8 pages"
        assert r7.draft_brief.timeline == "July 1"
