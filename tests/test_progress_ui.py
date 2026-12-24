from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_day_by_day_bars_show_sport_colored_load():
    source = (ROOT / "web" / "load.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()

    assert "C.loads[d]" in source
    assert "activityTrainingLoad" in source
    assert "class=\"stack\"" in source
    assert "var(--${k})" in source
    assert "legend(sports)" in source
    assert "['Sleep'" not in source.split("Day by day", 1)[1]
    assert "orbs" not in source
    assert "slept / 36000" not in source
    assert ".orbs" not in css
    assert ".tube .stack" in css
    assert "flex-direction: column-reverse" in css


def test_form_range_selector_uses_short_week_options():
    source = (ROOT / "web" / "progress.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()

    assert 'data-v="7"' in source and ">1w<" in source
    assert 'data-v="28" aria-pressed="true">4w<' in source
    assert 'data-v="91"' in source and ">3 months<" in source
    assert "6 weeks" not in source.split('id="range"', 1)[1].split("</div>", 1)[0]
    assert "6 months" not in source.split('id="range"', 1)[1].split("</div>", 1)[0]
    assert "1 year" not in source.split('id="range"', 1)[1].split("</div>", 1)[0]
    assert "setRange(28)" in source
    assert "setRange(182)" not in source
    assert "#range" in css
    assert "flex-wrap: nowrap" in css


def test_progress_has_cycling_and_running_subtabs():
    source = (ROOT / "web" / "progress.js").read_text()

    assert 'id="sportTabs"' in source
    assert ">Cycling<" in source
    assert ">Running<" in source
    assert 'id="sport-ride"' in source
    assert 'id="sport-run"' in source
    assert "Power zones" in source
    assert "Running pace" in source
    assert "showSport" in source
