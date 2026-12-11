// A setting's row in a tweakpane pane, as the options panel and the control desk both show
// it: a slider, a box or a list, with what it does on hover and, for a slider, a right click
// on its name that puts it back as the look had it.

// A heading in a list of choices, over the group named `label`: a choice that cannot be
// picked. Its value is one no setting has.
export const heading = (label, n) => ({ text: `──── ${label} ────`, value: `\u0000heading ${n}` });

// Adds the row for the setting `s` (an entry of SETTINGS) to `parent`, bound to `model[s.name]`,
// and returns its binding. The options:
// - `index`: where among `parent`'s rows it goes, at the end if not given;
// - `only`: the choices to offer in place of the setting's own;
// - `onChange(name, value)`: a change made in the row;
// - `onPutBack(name)`: a right click on a slider's name;
// - `isRefreshing()`: true while the rows catch up with the values, so that does not echo back;
// - `explain(row, text)`: gives the row its words on what the setting does;
// - `pickable(row, name, headings)`: makes a list one the up and down keys can step through,
//   with the choices numbered in `headings` headings that cannot be chosen.
export function bindSetting(parent, model, s, { index, only = null, onChange, onPutBack, isRefreshing, explain, pickable }) {
  const params = { label: s.label, index };
  if (s.kind === 'number') Object.assign(params, { min: s.min, max: s.max, step: s.step });
  const choices = only ?? s.choices ?? s.choicesFor?.(model.palette);
  const option = (c) => ({ text: c, value: c });
  // A setting whose choices are in groups has each group under its heading, after any
  // choice that is in no group. A group none of whose choices are offered is left out.
  const groups = s.groups ?? [];
  const grouped = new Set(groups.flatMap((group) => group.choices));
  const options = (choices ?? []).filter((c) => !grouped.has(c)).map(option);
  // Which of the options are headings, by number.
  const headings = [];
  groups.forEach((group, n) => {
    const offered = group.choices.filter((c) => choices.includes(c));
    if (offered.length === 0) return;
    headings.push(options.length);
    options.push(heading(group.label, n), ...offered.map(option));
  });
  if (choices) params.options = options;
  const binding = parent.addBinding(model, s.name, params).on('change', (event) => {
    if (!isRefreshing()) onChange(s.name, event.value);
  });
  if (choices) pickable(binding.element, s.name, headings);
  explain(binding.element, s.kind === 'number' ? [s.help, 'right click the name to put it back as the look had it'].filter(Boolean).join('. ') : s.help);
  // A right click on a slider's name puts it back as the look that is on brought it.
  if (s.kind === 'number') {
    binding.element.querySelector('.tp-lblv_l')?.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      onPutBack(s.name);
    });
  }
  return binding;
}
