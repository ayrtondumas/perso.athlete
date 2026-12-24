import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def zone_labels(ftp):
    script = f"""
import {{ zoneLabels }} from './web/zones.js'
const int = v => Math.round(v).toLocaleString('en-US')
console.log(JSON.stringify(zoneLabels({ftp}, int)))
"""
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=ROOT, text=True))


def test_power_zone_labels_add_one_watt_as_a_number():
    labels = zone_labels(204)

    # given
    # ftp 204 W, so recovery ends at 112 W and the next zone starts at 113 W

    # when
    # zoneLabels formats each band from the same percentages as the Progress page

    # then
    assert labels == [
        "≤ 112 W",
        "113–153 W",
        "154–184 W",
        "185–214 W",
        "215–245 W",
        "246+ W",
    ]
    assert all("1121" not in label and "1531" not in label and "1841" not in label for label in labels)
