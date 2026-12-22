# Desktop UI review

See the [str0m readiness review](str0m-readiness.md) for Windows call results and remaining stable release checks.

Scope covers the shared Vekko interface on main and experimental. The browser review used the experimental offline preview. It cannot validate capture devices, native window behavior or a real account.

## Findings and changes

| Priority | Screen | Problem | Change |
| --- | --- | --- | --- |
| High | Setup and sign-in | A developer address was filled in by default. Login could still target the previous server during editing. | Start with a saved address or an empty field. Keep credentials hidden during editing. Clear them on server change. |
| High | Chat | Enter could send during input method composition. Multiline drafts stayed one row tall. | Protect composition, retain Shift+Enter, and grow the field up to the height cap in supporting WebViews. |
| High | Quick Switcher | Keyboard selection could leave the visible list. A custom modal lacked focus containment. | Use the existing Radix dialog, expose the selected option and keep it in view. |
| High | Navigation | Tab lists lacked arrow navigation. Channel mute controls only appeared on hover. | Add arrow keys, Home and End. Show mute controls on keyboard focus. |
| Medium | Offline preview | The banner explained the limitation without a route to setup. | Pair the mascot with a direct return action. Keep the preview clearly labeled. |
| Medium | Setup | Small windows could clip centered content. Progress lacked a numeric accessible value. | Allow scrolling from the top. Use a waveform around the mascot, named actions and accessible progress. |
| Medium | Messages and channels | Faint timestamps, small role badges and long lines made scanning difficult. | Increase text contrast, limit message line length and give the current channel a separate marker. |
| Medium | Settings and calls | A tall category rail could crowd out settings. Active share and camera icons used the fill color for foregrounds. | Limit rail height on narrow screens and use theme-specific foregrounds. |
| Medium | Motion | Tab overshoot and a ripple competed. Hover icons snapped back on exit. | Use one short glide, reversible hover transitions and small button feedback. Respect system and app motion preferences. |

## Remaining checks

- Use Windows WebView2 at 125%, 150% and 200% display scaling. Check long server names, zoomed settings, the member list and thread panel together. Older WebViews may keep a scrollable one-line composer.
- Test a real server change, email verification, microphone and camera permission failures, screen picker and incoming calls with two accounts. The offline preview does not cover these.
- Check light and dark themes with every accent and user-defined role color. Custom author colors still need individual contrast checks.
- Test with Narrator, a real CJK input method and Windows reduced motion. Automated keyboard tests cover interaction logic but cannot establish accessibility conformance.
