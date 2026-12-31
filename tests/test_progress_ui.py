from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_day_by_day_bars_show_sport_colored_load():
    source = (ROOT / "web" / "load.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()

    assert "C.dur(a)" in source
    assert "activityTrainingLoad" in source
    assert 'class="hbars"' in source
    assert "var(--${a.sport})" in source
    assert "legend(sports)" in source
    assert "['Sleep'" not in source
    assert "orbs" not in source
    assert "slept / 36000" not in source
    assert ".orbs" not in css
    assert ".hbars" in css
    assert "flex-direction: column" in css
    assert "C.W" in source
    assert "total hours" in source


def test_progress_opens_on_my_week_without_removed_sections():
    source = (ROOT / "web" / "progress.js").read_text()
    load = (ROOT / "web" / "load.js").read_text()

    assert "fitnessSection()" in source
    assert "myWeekSection()" in source
    assert source.index("fitnessSection()") < source.index("myWeekSection()")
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
    assert "<small>Fitness</small>" in load
    assert "<small>Fatigue</small>" in load
    assert "<small>Year ago</small>" not in source


def test_training_section_keeps_form_and_shared_range():
    source = (ROOT / "web" / "progress.js").read_text()
    load = (ROOT / "web" / "load.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()
    charts = (ROOT / "web" / "charts.js").read_text()
    coach = (ROOT / "web" / "coach.js").read_text()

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
    assert "slow += (x - slow) / 42" in coach
    assert "fast += (x - fast) / 7" in coach
    assert "form: slow - fast" in coach
    assert "activityTrainingLoad" in coach
    assert 'id="fitChart"' in load
    assert "fitChart()" in source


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
    assert "--section: #fdfcfdb8" in css
    assert "--inset: #ffffff8a" in css
    assert "--section: #130b197a" in css
    assert "--inset: #ffffff14" in css
    assert ".prog > section" in css
    assert "background: var(--section)" in css
    assert "background: var(--inset)" in css
    assert "background: var(--tile)" in css
    assert "backdrop-filter: blur(16px)" in css
    assert "prefers-reduced-transparency" in css
    assert 'class="block"' in health
    assert 'class="block"' in activity


def test_sport_legends_use_icon_only_labels():
    lib = (ROOT / "web" / "lib.js").read_text()
    load = (ROOT / "web" / "load.js").read_text()
    sky = (ROOT / "web" / "sky.js").read_text()
    icons = (ROOT / "web" / "icons.js").read_text()
    activity = (ROOT / "web" / "activity.js").read_text()
    progress = (ROOT / "web" / "progress.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()

    assert 'from \'./icons.js\'' in lib
    assert 'from \'./icons.js\'' in activity
    assert 'from \'./icons.js\'' in progress
    assert "aria-label=\"${esc(l)}\"" in lib
    assert "title=\"${esc(l)}\"" in lib
    assert 'class="sport"' in lib
    assert "[l, `var(--${k})`, k]" in load
    assert "[l, `var(--${k})`, k]" in sky
    assert "ride:" in icons and "run:" in icons and "swim:" in icons
    assert "mountain:" in icons and "other:" in icons
    assert "const ICONS" not in activity
    assert "const ICONS" not in progress
    assert ".legend .sport" in css
    assert ".legend.icons" in css
    assert "justify-content: center" in css
    assert "color: var(--c)" in css
    assert "--ride:" in css and "--run:" in css and "--swim:" in css
    assert 'class="legend${items.some' in lib
    assert "M12 19v-4l-3-3 5-4 2 3h3" in icons
    assert "M15 21v-4l-4-3 1-6" in icons
    assert "M6 11l4-2 3.5 3-1.5 2" in icons
    assert "m8 3 4 8 5-5 5 15H2L8 3z" in icons
    assert "M22 12h-2.48a2 2 0 0 0-1.93 1.46" in icons


def test_my_week_cards_keep_single_line_labels_and_aligned_values():
    load = (ROOT / "web" / "load.js").read_text()
    css = (ROOT / "web" / "sky.css").read_text()

    assert '<span>vs last week</span>' in load
    assert ".meters.three small:first-child" in css
    assert "white-space: nowrap" in css
    assert ".meters.three .num" in css
    assert ".delta span" in css
    assert "display: grid" in css.split(".meters.three .delta {", 1)[1].split("}", 1)[0]
    assert ".days.weekbars .d" in css
    assert "align-items: stretch" in css
    assert ".days.weekbars .d.now b" in css
