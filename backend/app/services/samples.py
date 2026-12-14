"""Three built-in sample client requests for quick testing and demos."""

from app.schemas.brief import SampleRequest

BUILTIN_SAMPLES: list[SampleRequest] = [
    SampleRequest(
        id="vague_website",
        title="5-Word Vague WhatsApp Request",
        channel="WhatsApp",
        text="Build a modern website quickly.",
        description="Minimal client message with vague style and urgency, missing scope, pages, assets, and budget.",
    ),
    SampleRequest(
        id="agency_saas_handoff",
        title="Founder SaaS Landing Page DM",
        channel="LinkedIn DM",
        text=(
            "Hey! We need a clean landing page for our B2B analytics tool before May 15. "
            "Must include a pricing table, demo booking form, and Stripe checkout for the starter plan ($49/mo). "
            "We have our logo and brand colors ready, will share copy next week. Keep it simple and fast."
        ),
        description="Mixes confirmed features and partial assets with vague terms ('clean', 'simple', 'fast') and missing hosting/revisions.",
    ),
    SampleRequest(
        id="messy_email_thread",
        title="Messy Email Thread with Conflicting Dates",
        channel="Email",
        text=(
            "From: maya@oakridgeclinic.com\n"
            "Subject: Clinic redesign\n\n"
            "Hi team,\n"
            "We want to redesign our 6-page clinic website (Home, Services, Doctors, Insurance, Blog, Contact). "
            "Patients need an online appointment request form. Budget is around $3,500.\n"
            "Ideally we launch by June 1 before the summer campaign—actually wait, our director asked if "
            "May 20 is doable instead? Also make it look modern and trustworthy. Let us know what you need from us!"
        ),
        description="Realistic email with confirmed page count and budget, conflicting launch dates, and missing hosting/done criteria.",
    ),
]


def get_builtin_samples() -> list[SampleRequest]:
    return list(BUILTIN_SAMPLES)
