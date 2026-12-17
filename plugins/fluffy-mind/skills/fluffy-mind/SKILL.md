---
name: fluffy-mind
description: Create or update editable maps in fluffy-mind when the user asks to display a mind map or node graph, edit topics or Markdown notes, style nodes, or rearrange branches.
---

# fluffy-mind

When asked to show a mind map or node graph in the app, connect to its local HTTP MCP server and call `get_instructions` for the running version's guide.

1. Put the main topic in the root. Group related ideas into branches and use short titles in the user's language.
2. Call `create_mind_map` once with `version: 1`, a `rootId`, and an ordered `nodes` array. Give every node a unique ID and a title. Set the root's `parentId` to null and every other node's `parentId` to its parent's ID. Use `side` only on direct children of the root.
3. For a node graph, pass `"view": "node_graph"` alongside `rootId`. For a mind map, pass `"view": "mind_map"` or omit `view` (the default). The canvas buttons can switch views after opening.
4. Check the result for `windowId` and `nodeCount`. Each successful call opens a new unsaved document. The user can edit it and save with ⌘S or Ctrl+S.

Example arguments for opening a node graph:

```json
{"version":1,"view":"node_graph","rootId":"root","nodes":[{"id":"root","parentId":null,"title":"Launch"},{"id":"plan","parentId":"root","title":"Plan"}]}
```

## Edit an existing window

Use the returned `windowId`, or use `list_mind_maps` and inspect candidate windows with `get_mind_map`. Read the target window to get its live `document` and `revision`. Pass this revision to each edit and use the revision in the result for the next edit. If the revision is stale, read again and reconcile the requested change with the user's edits. If the editor is busy, let the user finish the active edit.

The `titles` object in `list_mind_maps` maps window IDs to display titles. To name a document, include a top-level `title` in `create_mind_map` or call `set_document_title` with `windowId`, `revision`, and `title` (one line, 1–160 characters). Pass `title: null` to follow the primary root topic again. This tool preserves topics, filename, and viewport. Keep `document.title` when replacing a map with `update_mind_map`.

Call `edit_node` with `windowId`, `revision`, `nodeId`, and one `operation`. Use a fresh node ID for an addition. The following examples show the operation object.

| Action | Operation |
| --- | --- |
| Add a child | `{"type":"add","parentId":"root","title":"Milestone"}` |
| Change a title | `{"type":"rename","title":"First milestone"}` |
| Add or replace a Markdown note | `{"type":"set_note","note":"**Owner**: Mina"}` |
| Delete a note | `{"type":"set_note","note":null}` |
| Set the canvas title color | `{"type":"set_color","color":"#3584E4"}` |
| Restore the default title color | `{"type":"set_color","color":null}` |
| Move a subtree before a sibling | `{"type":"move","parentId":"root","side":"left","beforeId":"review"}` |

Omit `beforeId` to append. Set `side` only when moving directly under the root. The canvas calculates coordinates from the tree. For a multi-node update, edit the document returned by `get_mind_map` and pass the complete document with its `windowId` and `revision` to `update_mind_map`. Keep unrelated nodes, notes, and colors. Changes appear in the existing window and can be saved with ⌘S or Ctrl+S.

If the connection fails, check that fluffy-mind is running and the client is using its endpoint. The installed app uses port 7441 and the development app uses port 7442 by default.

New maps and successful topic edits fit the active canvas in the target window. Call `fit_view({windowId})` to fit once, or `set_zoom_mode({windowId, mode})` with `fit_view` to follow layout and window changes or `free` to keep the current center and scale. These commands preserve the document revision. Reading a map leaves its viewport in place.

## Check layout visually

When the user asks for a layout change (placement, alignment, overlap, spacing), call `capture_view` before and after the change and check the picture by eye. Call `fit_view` first to get every node in the picture.

## Track work on topics

An optional node `status` is one of `todo`, `doing`, `blocked`, or `done`. Ordinary topics omit it. Store the state here and preserve the topic title, note, and color.

Read the current revision and call `update_task_statuses` with `windowId`, `revision`, and `changes`, for example `[{"nodeId":"draft","status":"doing"},{"nodeId":"review","status":"blocked"}]`. Use an explicit null status to turn a task back into an ordinary topic. Send each ID once. An invalid change or stale revision rejects the entire batch. Use the returned revision for subsequent edits.

Call `query_tasks` with `windowId` and optionally `rootId` to inspect a branch including its root. Pass `statuses:["blocked"]` for blocked work or `statuses:["todo","doing","blocked"]` for unfinished work. The returned `done` and `total` cover every task in the branch regardless of the result filter.
