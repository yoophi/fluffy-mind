---
name: fluffy-mind
description: Create an editable mind map in the fluffy-mind desktop app when the user asks to show a topic, project, or session summary as a mind map.
---

# fluffy-mind

When asked to show a mind map in the app, connect to its local HTTP MCP server and call `get_instructions` for the running version's guide.

1. Put the main topic in the root. Group related ideas into branches and use short titles in the user's language.
2. Call `create_mind_map` once with `version: 1`, a `rootId`, and an ordered `nodes` array. Give every node a unique ID and a title. Set the root's `parentId` to null and every other node's `parentId` to its parent's ID. Use `side` only on direct children of the root.
3. Check the result for `windowId` and `nodeCount`. Each successful call opens a new unsaved document. The user can edit it and save with ⌘S or Ctrl+S.

If the connection fails, check that fluffy-mind is running and the client is using its endpoint. The installed app uses port 7441 and the development app uses port 7442 by default.
