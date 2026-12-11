---
"@react-av/vtt-core": patch
---

Keep marked cue text fully visible and structurally intact. Voice (`<v>`) cues now attach their node so the speaker annotation and enclosed text are no longer dropped, and end tags are resolved by walking the open-node stack so nested, unclosed, and misordered tags recover instead of swallowing the rest of the cue or leaking into the next one. Language stack entries are balanced on implicit closes, empty class names are filtered out, and class tokens no longer pick up a stale tag-name buffer. Rendering emits a titled inline element for voices, `lang`/`class` attributes on the right elements, matched `ruby`/`rt` pairs, decoded character references, and inert timestamps, while unknown tags are ignored without dropping their text.
