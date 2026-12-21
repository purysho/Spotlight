# Accessibility

Spotlight targets WCAG 2.2 AA as a design goal. It has not yet had an independent audit or a full screen-reader test matrix, so no conformance claim is made.

## Built-in support

- A **Skip to main content** link is the first focusable element.
- The shell uses landmark regions (navigation, banner, main), one level-1 heading per page and descriptive button/link text.
- Dialogs use the native `<dialog>` element, which provides focus containment, Escape dismissal and background inertness through the browser.
- Draws, toasts, import previews and stage updates use live regions or `role="status"` so important changes are announced. The projector has a visually hidden polite live region for the selected label.
- The single-screen stage hides teacher controls visually and from assistive technology. Escape opens a neutral cover with an explicit **Show teacher controls** button, so the return path is keyboard operable and deliberate.
- Focus styles are visible and buttons have disabled, hover and active states. Form controls have associated labels; icon-only buttons use accessible names.
- `prefers-reduced-motion: reduce` removes non-essential animation and transition durations. The projector payload can also suppress celebration motion.
- Colour is not the only signal for outcomes, counts or errors; text labels accompany colour changes.
- The interface supports English (UK) and Simplified Chinese, with the document language updated for assistive technology.

## Keyboard and stage operation

- Tab and Shift+Tab move through controls; Enter and Space activate the focused button.
- In a focusable stage preview, Space draws the next pupil. Draw and outcome controls are ordinary buttons and work from the keyboard.
- Escape on the single-screen stage opens the neutral cover instead of revealing pupil information immediately.
- The projector offers a full-screen control and a clear exit button. Browser full-screen restrictions are handled with a visible error message.

## Current limitations

- A manual audit with NVDA/VoiceOver/TalkBack, Windows High Contrast, 200% zoom and long translated strings is still recommended before school-wide deployment.
- The dense skills matrix scrolls horizontally on narrow screens; it is usable with touch and keyboard but is primarily designed for a teacher's laptop or desktop.
- The projector is a visual classroom aid. Spoken announcements are provided by the live region, but teachers who need a different pace can use the pause and single-screen controls.

Please report accessibility barriers through the repository issue tracker or the contact details in [SECURITY.md](../SECURITY.md).
