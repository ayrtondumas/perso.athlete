from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_day_by_day_bars_show_sport_colored_load():
    source = (ROOT / "web" / "load.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()

    assert "C.loads[d]" in source
    assert "activityTrainingLoad" in source
    assert 'class="stack"' in source
    assert "var(--${k})" in source
    assert "legend(sports)" in source
    assert "['Sleep'" not in source
    assert "orbs" not in source
    assert "slept / 36000" not in source
    assert ".orbs" not in css
    assert ".tube .stack" in css
    assert "flex-direction: column-reverse" in css


def test_progress_opens_on_my_week_without_removed_sections():
    source = (ROOT / "web" / "progress.js").read_text()
    load = (ROOT / "web" / "load.js").read_text()

    assert "myWeekSection()" in source
    assert source.index("myWeekSection()") < source.index('id="training"')
    assert "<h2>My week</h2>" in load
    assert "Activities" in load and "Training load" in load and "Readiness" in load
    assert "vs last week" in load
    assert "bbmax" in load
    assert "Fitness ${C.drop}" not in source
    assert "Fatigue risk" not in source
    assert "Limit tomorrow" not in source
    assert "Work on this" not in source
    assert "aurora" not in source
    assert "<small>Fitness</small>" not in source
    assert "<small>Fatigue</small>" not in source
    assert "<small>Year ago</small>" not in source


def test_training_section_keeps_form_and_shared_range():
    source = (ROOT / "web" / "progress.js").read_text()
    load = (ROOT / "web" / "load.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()
    charts = (ROOT / "web" / "charts.js").read_text()

    assert 'id="training"' in source
    assert "<h2>Training</h2>" in source
    assert "Training form" in source
    assert 'id="strip"' in source
    assert 'data-v="28" aria-pressed="true">4w<' in source
    assert 'data-v="91"' in source and ">3 months<" in source
    assert 'data-v="365"' in source and ">1 year<" in source
    assert ">1w<" not in source.split('id="range"', 1)[1].split("</div>", 1)[0]
    assert "setRange(28)" in source
    assert "loadChart(v)" in source
    assert "sportDays" in load and "sportDays" in charts
    assert "span <= 91 ? 13 : 52" in load
    assert "loadLegend" in load
    assert "Builds fitness" in load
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
    assert source.index('id="training"') < source.index('id="sportTabs"')


def test_sections_use_elevated_surfaces():
    css = (ROOT / "web" / "sky.css").read_text()
    health = (ROOT / "web" / "health.js").read_text()
    activity = (ROOT / "web" / "activity.js").read_text()

    assert "--section:" in css
    assert "--inset:" in css
    assert "--section: #ffffff8f" in css
    assert "--inset: #ffffff6b" in css
    assert "--section: #1e1528" in css
    assert "--inset: #271b34" in css
    assert ".prog > section" in css
    assert "background: var(--section)" in css
    assert "background: var(--inset)" in css
    assert "background: var(--tile)" in css
    assert 'class="block"' in health
    assert 'class="block"' in activity
