# Third-Party Notices

Deck is an independent project. This file lists the third-party packages it
depends on.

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
