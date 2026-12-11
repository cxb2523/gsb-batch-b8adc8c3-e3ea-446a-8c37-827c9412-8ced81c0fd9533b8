/**
 * ranui for the menu layer: dark theme, r-button, and r-select (tokens and Geist font are wired in src/styles.css).
 * Tabs, toggles, sliders, and short segmented controls (map / graphics / radio) stay custom —
 * r-tabs shadow DOM breaks panel focus loops; short option sets read better as `.seg` chips.
 * Language uses r-select so adding a locale is one `<r-option>` (and ranui styles the panel).
 */
import 'ranui/button';
import 'ranui/select';
import { setTheme } from 'ranui/theme';

setTheme('dark');
