import unittest

from tools.playtest.detectors import StateDetectors


SOLID = {"minX": -100, "maxX": 100, "y": 0, "kind": "solid"}
PASS_THROUGH = {"minX": -100, "maxX": 100, "y": 0, "kind": "pass-through"}


def state(y, grounded, platform=SOLID):
    return {
        "localSlot": 0,
        "blast": {"minX": -500, "maxX": 500, "minY": -500, "maxY": 500},
        "platforms": [platform],
        "fighters": [{
            "x": 0, "y": y, "grounded": grounded, "eliminated": False,
        }],
    }


def check(detector, now_s, match_state):
    return detector.check(now_s, match_state, False, [])


class FallThroughDetectorTests(unittest.TestCase):
    def test_fires_after_local_fighter_falls_below_solid_platform(self):
        detector = StateDetectors()
        self.assertEqual(check(detector, 0, state(0, True)), [])
        bugs = check(detector, 0.1, state(-5, False))
        self.assertEqual(len(bugs), 1)
        self.assertEqual(bugs[0][0], "fall_through")

    def test_normal_jump_does_not_fire(self):
        detector = StateDetectors()
        self.assertEqual(check(detector, 0, state(0, True)), [])
        self.assertEqual(check(detector, 0.1, state(20, False)), [])
        self.assertEqual(check(detector, 0.2, state(0, True)), [])

    def test_drop_through_pass_through_platform_does_not_fire(self):
        detector = StateDetectors()
        self.assertEqual(check(detector, 0, state(0, True, PASS_THROUGH)), [])
        self.assertEqual(check(detector, 0.1, state(-5, False, PASS_THROUGH)), [])


if __name__ == "__main__":
    unittest.main()
