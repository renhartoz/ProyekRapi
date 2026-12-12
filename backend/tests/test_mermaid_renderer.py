from pathlib import Path

import pytest

from app.services.mermaid_renderer import MermaidRenderer


def _write_cli(path: Path, body: str) -> Path:
    script = path / "fake-mmdc"
    script.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
    script.chmod(0o755)
    return script


_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR"
    b"\x00\x00\x00\x01"
    b"\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00"
)


def _image_script() -> str:
    return (
        'out=""\n'
        'while [ "$#" -gt 0 ]; do\n'
        '  case "$1" in\n'
        '    -o) out="$2"; shift 2 ;;\n'
        '    *) shift ;;\n'
        "  esac\n"
        "done\n"
        'cat "$PNG_SOURCE" > "$out"\n'
        'printf "call\\n" >> "$COUNTER"\n'
    )


def test_render_uses_cache_and_returns_image_bytes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    counter = tmp_path / "counter.log"
    png_source = tmp_path / "source.png"
    png_source.write_bytes(_PNG)
    script = _write_cli(tmp_path, _image_script())
    monkeypatch.setenv("COUNTER", str(counter))
    monkeypatch.setenv("PNG_SOURCE", str(png_source))
    renderer = MermaidRenderer(cli_path=str(script), cache_dir=tmp_path / "cache")

    first = renderer.render("flowchart LR\n  A --> B")
    second = renderer.render("flowchart LR\n  A --> B")

    assert first == _PNG
    assert second == _PNG
    assert counter.read_text(encoding="utf-8").count("call") == 1


def test_render_rejects_non_png_output(tmp_path: Path) -> None:
    script = _write_cli(
        tmp_path,
        'out=""\n'
        'while [ "$#" -gt 0 ]; do\n'
        '  case "$1" in\n'
        '    -o) out="$2"; shift 2 ;;\n'
        '    *) shift ;;\n'
        "  esac\n"
        "done\n"
        'printf "NOTPNG" > "$out"\n',
    )
    renderer = MermaidRenderer(cli_path=str(script), cache_dir=tmp_path / "cache")

    assert renderer.render("flowchart LR\n  A --> B") is None


def test_render_returns_none_when_cli_fails(tmp_path: Path) -> None:
    script = _write_cli(tmp_path, "exit 3")
    renderer = MermaidRenderer(cli_path=str(script), cache_dir=tmp_path / "cache")

    assert renderer.render("flowchart LR\n  A --> B") is None


def test_render_returns_none_when_cli_is_missing(tmp_path: Path) -> None:
    renderer = MermaidRenderer(
        cli_path=str(tmp_path / "missing-mmdc"),
        cache_dir=tmp_path / "cache",
    )

    assert renderer.available() is False
    assert renderer.render("flowchart LR\n  A --> B") is None


def test_render_returns_none_when_disabled(tmp_path: Path) -> None:
    script = _write_cli(tmp_path, 'printf "PNGDATA" > /dev/null')
    renderer = MermaidRenderer(
        cli_path=str(script),
        cache_dir=tmp_path / "cache",
        enabled=False,
    )

    assert renderer.render("flowchart LR\n  A --> B") is None


@pytest.mark.skipif(
    MermaidRenderer().available() is False,
    reason="mmdc is not installed",
)
def test_real_mermaid_render_when_available(tmp_path: Path) -> None:
    renderer = MermaidRenderer(cache_dir=tmp_path)

    payload = renderer.render("flowchart LR\n  A --> B")

    assert payload is not None
    assert payload.startswith(b"\x89PNG")
    assert list(tmp_path.glob("*.png"))
