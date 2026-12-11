# Content gap and expansion roadmap

[aaa-gap-analysis.md](aaa-gap-analysis.md) compares visuals and rendering. This doc compares **content and gameplay**: what players can do and why they would run again. Current numbers come from code; industry figures are sourced; items marked [common knowledge] are general expectations not line-verified.

## 1. Current state

| Area                | What exists today                                                                                                                                      | Code location               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| Level               | One map: Berth 4, ~80 × 60 m, 4 zones (gate, yard, shed, quay); no level select UI                                                                     | `world/levels/index.ts:16`  |
| Objective           | Cut 3 uplink relays (hold E 2.4 s), then board ship (hold 4.2 s); no timer, no checkpoints                                                             | `systems/game.ts:975-1070`  |
| Run variance        | Pressure (calm / standard / hot: patrol, wave size, on-field cap 7/9/11), weather (clear / wet / storm), relay positions jitter ±1.8 m                 | `systems/run-variations.ts` |
| Enemies             | 2 types: seagull drone (45 HP, triple burst, crash explosion), lurcher (140 HP, quad burst + lunge, uses cover); no boss; “harbor master” in copy only | `systems/weapon/actors.ts`  |
| Weapons             | One: K-Line auto rifle (720 rpm, 26 damage, 30-round mag); fire-mode switch on model but no gameplay mode switch                                       | `systems/weapon/create.ts`  |
| Abilities           | Walk / run / crouch / jump / ADS; no grenades, skills, slide, climb                                                                                    | `systems/input.ts`          |
| Half-wired          | Melee bound (F / V, gamepad) but never fires; `addAmmo` / `heal` exist but unused (no pickups); radio voice (`i18n/voice.ts`) unused                   | various                     |
| Narrative           | 8 “command center” radio lines (text only), one lore blurb, 3.5 s intro                                                                                | `i18n/messages.ts:168`      |
| Scoring             | End screen: time, accuracy, kills, retries, 6-tier rating                                                                                              | `systems/game.ts:1175`      |
| Progression / saves | None: no best times stored, unlocks, difficulty, achievements                                                                                          | —                           |
| Modes               | This mission only                                                                                                                                      | —                           |
| Already solid       | 63 procedural SFX (6 surface impacts), 5-track dynamic score, hit feedback, directional damage, gamepad / touch / rebind, accessibility, EN/ZH         | `systems/fx-synth.ts` etc.  |

A run is ~5–7 minutes. One clear teaches almost all content.

## 2. vs. industry

|               | Cordon                              | Typical indie FPS scale                                                                                                  | Reference                                                                                                                                                                                                                            |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Length        | 5–7 min/run                         | 7–10 h campaign (DUSK, Ion Fury, Boltgun)                                                                                | [HowLongToBeat: DUSK](https://destructoidmod.netlify.app/host-https-howlongtobeat.com/game/50829), [Ion Fury](https://cubiq.ru/gametime/ion-fury/), [Boltgun](https://sirusgaming.com/warhammer-40k-boltgun-length-how-long-to-beat) |
| Levels        | 1                                   | ~3 chapters × ~10 levels [common knowledge]                                                                              | —                                                                                                                                                                                                                                    |
| Enemy variety | 2                                   | 8–15 roles: fodder, ranged, rush, flying, heavy, support [common knowledge]                                              | —                                                                                                                                                                                                                                    |
| Weapons       | 1, no mods                          | Doom Eternal: 10 guns, 7 with 2 mods each                                                                                | [PCGamesN](https://www.pcgamesn.com/doom-eternal/how-long-is-doom-eternal)                                                                                                                                                           |
| Replay hooks  | Random pressure and weather per run | Multi-axis ranks (ULTRAKILL), map mastery (Hitman), mission modifiers (Deep Rock Galactic), enemy placement RNG (SWAT 4) | [ULTRAKILL](https://ultrakill.wiki.gg/wiki/Levels), [Hitman](https://www.powerpyx.com/hitman-3-challenges-guide-masteries/), [DRG](https://deeprockgalactic.wiki.gg/wiki/Mission)                                                    |
| Browser games | First run pays load cost            | Poki: first bundle &lt; 5 MB; at 10 MB ~20% US players drop during load                                                  | [W3C games workshop](https://www.w3.org/2018/12/games-workshop/papers/size-matters.html), [Poki](https://developers.poki.com/guide/web-game-engines)                                                                                 |

**Takeaway**: indie games at this scale do not fill hours with map count—they make one map worth repeating. Cordon’s map and look already support that; what’s missing:

- **Each run feels different**: layout, objectives, and rules shift on the map;
- **Something to chase**: ranks, challenges, unlocks;
- **Combat depth**: distinct enemy roles, weapon and ability choices.

References:

- ULTRAKILL P rank needs S on time, kills, and style, no deaths; secrets need P to open.
- Hitman: one map, 20 mastery levels and dozens of challenges in month one.
- DRG: up to 2 “warnings” and 1 “anomaly” per mission for higher payout.
- Ready or Not players report same map tiring ~run 12—RNG placement alone is not enough; goals and rules must vary.

## 3. Expansion roadmap

Order: finish half-wired features, then systems that make this map replayable, deepen combat, expand maps last. Hold the lines: all content generated in browser, no asset downloads; 60 fps on M3 (GPU-bound—profile new enemies and FX); don’t slow first load.

### Phase 1: Finish half-wired (small changes, immediate feel)

1. **Melee**: keys and SFX exist; add hit test, animation, damage (close lurchers). **Done** ([melee](design-notes.md)).
2. **Pickups**: ammo crates and med kits near cover; spawn rules in LevelDef; `addAmmo` / `heal` ready. **Done** ([pickups](design-notes.md)).
3. **Fire mode switch**: full-auto vs semi; model selector moves. **Done** ([fire-mode](design-notes.md)).
4. **Radio voice**: existing `voice.ts` (speech synthesis) + radio filter; 8 lines → 20–30 for damage, contact, relay cut, etc. **Done** ([radio-voice](design-notes.md)); browser TTS cannot join Web Audio graph—filter impossible; key clicks instead.
5. **Store best runs**: best time and grade per pressure tier; “new record” on end screen. **Done** ([best-records](design-notes.md)), per map and pressure tier.

### Phase 2: Make this map worth repeating (best ROI)

6. **Multi-axis grades**: time, stealth (relays cut without alarm), accuracy, damage taken—each tiered, then combined; top tier requires no death. **Done** ([run-grades](design-notes.md)).
7. **Mission modifier cards**: DRG-style, up to 2 “warnings” and 1 “anomaly” per run, each raises score multiplier. Examples:
   - Blackout: flashlight and lightning only;
   - Storm surge: low areas flood, slow movement;
   - Drone swarm: double seagulls, lower HP each;
   - Heavy rain: footsteps harder to hear;
   - Harbor master patrol: extra elite squad.
     Existing weather, pressure, relay jitter are the foundation.

   **Done** ([mutations](design-notes.md)): warnings for drone swarm, harbor master patrol, heavy rain; anomalies glass cannon, supply shortage; blackout and storm surge need lighting/movement changes—later.

8. **Daily seed**: fixed seed per day (layout, modifiers, relays); everyone same run. Local best; global leaderboard needs small backend (Cloudflare Workers + D1)—TBD. **Local part done** ([daily-run](design-notes.md)); global not built.
9. **Mastery challenges**: 20–40, e.g. “cut one relay undetected”, “semi-auto only clear”, “3 seagull kills in 5 s”. Unlock rifle mods or loadout gear; progress in localStorage. **Done** ([challenges](design-notes.md)): 24 challenges, 3 loadout unlocks.

### Phase 3: Combat depth

10. **6–8 enemy roles**:
    - Crane sniper (ranged suppress, laser telegraph);
    - Shield carrier (forces flanks);
    - Drone operator (seagulls until he dies);
    - Heavy (weak point on back);
    - Lurcher pack (flank);
    - Harbor master boss: intercept before boarding, phased fight.

    Introduce each in isolation, then mix. Elite variants of existing two (recolor, affixes) are cheap first step.

    **Progress**: elite variants **done** ([elite-enemies](design-notes.md)); new archetypes not yet.

11. **AI director**: Left 4 Dead style tension loop (build → peak → breathe) for spawns, pickups, lightning, rain—different pacing per run on same map. See [Valve L4D AI](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf). **Done** ([ai-director](design-notes.md)): reinforcements, pursuit, lightning, rain; pickups not wired.
12. **Rifle mods and throwables**:
    - Deepen rifle before second gun: 2–3 mods (underbarrel grenade, AP, suppressor affecting alarm);
    - One throwable: EMP vs drones.

    **Progress**: three mods **done** ([rifle-mods](design-notes.md)); EMP **done** ([emp](design-notes.md)); multi-weapon viewmodel, 2-bone arm IK, and reload animation architecture planned in [viewmodel-and-animation-plan.md](viewmodel-and-animation-plan.md).

### Phase 4: Mission structure and maps

13. **Different missions on same map**: sabotage today; add:
    - Timed extract (quay finale already uses this, [pier9-finale](design-notes.md));
    - Hold the crane (defense);
    - Infiltration (alarm = fail);
    - Assassinate harbor master.

    LevelDef already data-drives relays, extract, spawn points; new missions are mostly objective logic.

14. **Procedural layout**: Spelunky-style: guaranteed path entrance → boarding, then fill grid cells from 8–16 hand-authored templates (container alleys, open yard, under crane). See [Spelunky generation](https://tinysubversions.com/spelunkyGen).

    **Prerequisite**: scene today is procedural placement in `level-kit.ts` (6,455 lines) with hand-aligned anchors. Need “module + position” data first—a large refactor.

15. **Second map**: reuse port kit, new setting (dry dock interior, offshore rig). After systems stable; otherwise another one-and-done map.

    **Progress**: first new map “port office district” **done** ([office-map](design-notes.md)), district system and building parts.

### Worldbuilding and content independence

Direction: story, starting map, missions, and faction copy are Cordon-native; fragmented narrative. Landed: freight-yard start and enemies split into dedicated files.

### UI

16. **Menus on ran design system**: [ran](https://github.com/chaxus/ran), ranui where it fits. **Menu buttons and settings panel done** ([ranui-panels](design-notes.md)); neutral gray ranui theme; pause, death, end cards refreshed ([neutral-theme-cards](design-notes.md)). HUD colors only. Title screen redesign with boot and intro animation ([title-intro](design-notes.md)).

### Not recommended for now

- **Multiplayer PvP**: browser hit shooters are mostly multiplayer (Krunker, Shell Shockers) but need servers, anti-cheat, live ops—misaligned with “tech exploration, max quality”. Phase 2 daily seed + leaderboard gives partial “vs others” feel.
- **Long hand-crafted campaign**: highest cost, lowest replay value—do last.

## 4. Suggested first steps

Phase 1’s five items are small and wire existing pieces—good single batch. Afterward one run offers more: melee, pickups, fire modes, voiced radio, records to chase.

Then phase 2 multi-axis grades and modifier cards—small diffs, biggest replay lift, foundation for daily seed and challenges.
