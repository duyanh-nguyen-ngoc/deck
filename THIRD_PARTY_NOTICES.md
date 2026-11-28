# Third-Party Notices

Deck is an independent clean-room implementation. Portions of its architecture,
data model, and user experience are inspired by the following project.

## howznguyen/nookdeck

- Source: <https://github.com/howznguyen/nookdeck>
- License: MIT
- Usage: architectural inspiration for the LAN agent, phone deck / management
  UI split, layout schema, WebSocket chunked asset framing, and Windows
  platform adapter. No source code is copied verbatim.

## Runtime and build dependencies

Third-party packages are declared in `package.json` files and their licenses are
distributed with the packages themselves. A summary of direct dependencies:

| Package | License | Purpose |
|---|---|---|
| `typescript` | Apache-2.0 | Type checking and type stripping validation |
| `vitest` | MIT | Test runner |
| `@types/node` | MIT | Node.js type definitions |

Further dependencies (HTTP/WebSocket server, Preact, React, Tailwind CSS, QR
code generation) are added in later phases and will be listed here when they
land.
