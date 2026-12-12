from app.schemas.facts import RepoFacts
from app.schemas.metrics import ImpactMetric, ProjectMetrics
from app.services.artifacts import validate_numeric_claims

_FACTS = RepoFacts(repo="acme/demo", language="Python")


def _metrics(*metrics: tuple[float, str]) -> ProjectMetrics:
    return ProjectMetrics(
        impact_metrics=[ImpactMetric(value=value, unit=unit) for value, unit in metrics]
    )


def test_invented_percentage_is_unsupported() -> None:
    claims = validate_numeric_claims(
        "Efisiensi naik 87% setelah migrasi.",
        _FACTS,
        None,
    )

    assert claims == ["87%"]


def test_metric_backed_percentage_is_supported() -> None:
    claims = validate_numeric_claims(
        "Efisiensi naik 25% menurut survei awal.",
        _FACTS,
        _metrics((25, "%")),
    )

    assert claims == []

    decimal_claims = validate_numeric_claims(
        "Konversi naik 25,5% pada kuartal ini.",
        _FACTS,
        _metrics((25.5, "%")),
    )
    assert decimal_claims == []


def test_years_and_small_integers_are_ignored() -> None:
    claims = validate_numeric_claims(
        "Pada 2024 ada 3 pengguna dan 12 fitur dengan 2 tim.",
        _FACTS,
        None,
    )

    assert claims == []


def test_unsupported_percentage_is_deduplicated() -> None:
    claims = validate_numeric_claims(
        "Naik 40% lalu turun 40% dan naik lagi 40%.",
        _FACTS,
        _metrics((25, "%")),
    )

    assert claims == ["40%"]


def test_currency_matching_uses_metric_units() -> None:
    supported = validate_numeric_claims(
        "Pendapatan mencapai Rp 1.500.000 pada bulan pertama.",
        _FACTS,
        _metrics((1_500_000, "IDR")),
    )
    assert supported == []

    unsupported = validate_numeric_claims(
        "Pendapatan mencapai Rp 2.500.000 pada bulan pertama.",
        _FACTS,
        _metrics((1_500_000, "IDR")),
    )
    assert unsupported == ["Rp 2.500.000"]

    juta_supported = validate_numeric_claims(
        "Biaya server Rp 1,5 juta per tahun.",
        _FACTS,
        _metrics((1.5, "juta")),
    )
    assert juta_supported == []


def test_dollar_and_usd_claims_are_validated() -> None:
    supported = validate_numeric_claims(
        "ARR reached $50,000 in the first year.",
        _FACTS,
        _metrics((50_000, "$")),
    )
    assert supported == []

    unsupported = validate_numeric_claims(
        "ARR reached $75,000 in the first year.",
        _FACTS,
        _metrics((50_000, "$")),
    )
    assert unsupported == ["$75,000"]

    usd_supported = validate_numeric_claims(
        "The market is USD 2 million.",
        _FACTS,
        _metrics((2, "million")),
    )
    assert usd_supported == []


def test_currency_without_currency_metric_is_unsupported() -> None:
    claims = validate_numeric_claims(
        "Biaya operasional Rp 500.000 per bulan.",
        _FACTS,
        _metrics((25, "%")),
    )

    assert claims == ["Rp 500.000"]


def test_fenced_code_claims_are_ignored() -> None:
    content = "Prosa aman.\n\n```python\nprint('naik 90%')\nprint('Rp 9.000.000')\n```\n"
    claims = validate_numeric_claims(content, _FACTS, None)

    assert claims == []


def test_claims_inside_mermaid_fences_are_ignored() -> None:
    content = "```mermaid\nflowchart LR\n    A[Naik 90%] --> B\n```"
    claims = validate_numeric_claims(content, _FACTS, None)

    assert claims == []
