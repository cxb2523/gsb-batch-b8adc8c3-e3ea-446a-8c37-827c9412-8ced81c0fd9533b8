/** Default mission pacing (intro, waves, spawns, boarding, title camera); a level overrides it via `mergeMissionFlow`. */
const missionFlowDefaults = {
  introSeconds: 3.5,
  retryIntroSeconds: 1.3,
  interactRange: 2.2,
  interactFacing: 0.45,
  cutSeconds: 2.4,
  patrol: { spotter: 2, lurcher: 1 },
  waves: [
    { spotter: 3, lurcher: 1 },
    { spotter: 3, lurcher: 2 },
    { spotter: 4, lurcher: 3 },
  ],
  maxAlive: 9,
  spawnStagger: 0.85,
  spawnFar: 18,
  pursuitEvery: 7,
  pursuitMinAlive: 4,
  pursuitExtra: 5,
  boardSeconds: 4.2,
  boardMinAlive: 3,
  titleSpeed: 1.15,
  titleFov: 50,
};

export { missionFlowDefaults };
