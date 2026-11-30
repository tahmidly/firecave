# Third-party notices

## opencode

Firecave's visual design is adapted from [opencode](https://github.com/anomalyco/opencode), MIT License:

- the default light and dark theme (colour palette, semantic surface/text/border/overlay tokens, elevation shadows,
  radii, type scale and weights, scrollbar) in `app/globals.css`, from `packages/ui/src/styles` (tokens/colors.css,
  tokens/theme.css, theme.css, scrollbar.css);
- the window shell (titlebar and session tabs, sidebar rows and actions, side panel, resize handles, project avatars,
  menus, tooltips, buttons and form fields) in `app/page.tsx`, `components/TitleBar.tsx`, `components/Sidebar.tsx`,
  `components/RightPanel.tsx`, `components/ResizeHandle.tsx`, `components/ProjectPicker.tsx`, `components/shell/*` and
  `components/ui/*`, from `packages/app/src/shell` and `packages/ui/src` (actions, navigation/menu, overlays,
  data-display/project-avatar, forms);
- the icon artwork in `components/Icon.tsx`.

Colour values and style rules are taken from opencode; the components are re-implemented in React and Tailwind CSS.

MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Fonts

- Inter (`public/fonts/Inter.ttf`, taken from opencode) and IBM Plex Mono (`public/fonts/IBMPlexMono-*.woff2`, from the `@ibm/plex-mono` package) are licensed under the SIL Open Font License 1.1. The IBM Plex licence is in `public/fonts/IBMPlexMono-LICENSE.txt`.

## Orca

The task-tracker connectors (Jira, Linear and GitHub issues: `electron/trackers.ts`, `components/TasksPage.tsx`) and other
Orca-style UI flows are ported from the design and logic of Orca (https://github.com/stablyai/orca), reimplemented for
Firecave. Orca is licensed under the MIT License:

MIT License

Copyright (c) 2026 Lovecast Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
