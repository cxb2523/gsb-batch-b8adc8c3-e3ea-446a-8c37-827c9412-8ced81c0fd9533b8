"""Human-analog input: controllers (keyboard / touch) and the profiles that drive them."""
import math
import random

import page_js

KEYS = {"left": "KeyA", "right": "KeyD", "jump": "Space", "attack": "KeyF", "special": "KeyG", "shield": "Shift"}
TOUCH_POINTER_IDS = {"jump": 101, "attack": 102, "special": 103, "shield": 104}


class KeyboardController:
    def __init__(self, page):
        self.page = page
        self.down = set()

    def set_key(self, action, pressed):
        if pressed == (action in self.down):
            return
        key = KEYS[action]
        (self.page.keyboard.down if pressed else self.page.keyboard.up)(key)
        (self.down.add if pressed else self.down.discard)(action)

    def set_move(self, direction):
        self.set_key("left", direction < 0)
        self.set_key("right", direction > 0)

    def release_all(self):
        for action in list(self.down):
            self.set_key(action, False)


class TouchController:
    def __init__(self, page):
        self.page = page
        self.down = set()
        self.direction = 0

    def set_key(self, action, pressed):
        if pressed == (action in self.down):
            return
        self.page.evaluate(page_js.TOUCH_BUTTON, [action, pressed, TOUCH_POINTER_IDS[action]])
        (self.down.add if pressed else self.down.discard)(action)

    def set_move(self, direction):
        if direction != self.direction:
            self.page.evaluate(page_js.TOUCH_STICK, [direction])
            self.direction = direction

    def release_all(self):
        for action in list(self.down):
            self.set_key(action, False)
        self.set_move(0)


class Player:
    """Decides what to press every tick (~10 per second) from a slightly stale view
    of the match, like a human who reacts a few tenths of a second late."""

    CLOSE_ENOUGH = 35      # world units: stop walking when this near the target
    ATTACK_RANGE = (80, 70)  # world units: |dx|, |dy| within which attacks are aimed

    def __init__(self, profile, controller, seed):
        self.profile = profile
        self.controller = controller
        self.rng = random.Random(seed)
        self.first_delay = {"idle": None, "novice": self.rng.uniform(1.0, 3.0),
                            "active": self.rng.uniform(0.5, 1.5)}[profile]
        self.reaction_s = (0.25, 0.6) if profile == "novice" else (0.15, 0.35)
        self.shield_until = 0.0
        self.first_input_at = None
        self.last_attack_at = None
        self.move_direction = 0
        self.now_s = 0.0

    def tick(self, now_s, start_s, history):
        """history: list of (time_s, match_state); newest last."""
        self.now_s = now_s
        if self.first_delay is None or now_s - start_s < self.first_delay:
            return
        seen = self._state_seen_by_human(now_s, history)
        me = self._me(seen)
        if me is None or me["eliminated"]:
            self.controller.release_all()
            self.move_direction = 0
            return
        target = self._nearest_enemy(seen, me)
        if target is None:
            return
        dx, dy = target["x"] - me["x"], target["y"] - me["y"]
        self._walk(dx)
        in_range = abs(dx) < self.ATTACK_RANGE[0] and abs(dy) < self.ATTACK_RANGE[1]
        self._tap("attack", 0.7 if in_range else 0.15, now_s)
        self._tap("jump", 0.25 if dy > 50 and abs(dx) < 80 else 0.03, now_s)
        if self.profile == "active":
            self._tap("special", 0.08 if in_range else 0.0, now_s)
            self._shield(in_range, now_s)

    def _state_seen_by_human(self, now_s, history):
        cutoff = now_s - self.rng.uniform(*self.reaction_s)
        older = [state for t, state in history if t <= cutoff]
        return older[-1] if older else history[0][1]

    @staticmethod
    def _me(state):
        slot = state["localSlot"]
        return state["fighters"][slot] if slot >= 0 else None

    @staticmethod
    def _nearest_enemy(state, me):
        enemies = [f for i, f in enumerate(state["fighters"])
                   if i != state["localSlot"] and not f["eliminated"]]
        return min(enemies, key=lambda f: math.hypot(f["x"] - me["x"], f["y"] - me["y"]), default=None)

    def _walk(self, dx):
        direction = 0 if abs(dx) < self.CLOSE_ENOUGH else (1 if dx > 0 else -1)
        self.controller.set_move(direction)
        self.move_direction = direction
        if direction:
            self._note_input()

    def _tap(self, action, probability, now_s):
        """Press, then release on the next tick; a mashed button is down about half the time."""
        if action in self.controller.down:
            self.controller.set_key(action, False)
        elif self.rng.random() < probability:
            self.controller.set_key(action, True)
            self._note_input()
            if action == "attack":
                self.last_attack_at = now_s

    def _shield(self, in_range, now_s):
        if now_s < self.shield_until:
            return
        self.controller.set_key("shield", False)
        if in_range and self.rng.random() < 0.05:
            self.controller.set_key("shield", True)
            self.shield_until = now_s + 0.4
            self._note_input()

    def _note_input(self):
        if self.first_input_at is None:
            self.first_input_at = self.now_s

    def stop(self):
        self.controller.release_all()
