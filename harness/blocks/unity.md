### Unity
- Plan approval covers Unity changes too. Auto-approved `unityMCP` calls still need the approved plan.
- Before any Unity change via `unityMCP`: confirm the connected Editor's project path and the active scene match the task.
- Never hand-edit `.unity`, `.prefab`, `.asset` or `.meta` files. Change scenes, prefabs and assets through `unityMCP` tools or editor scripts.
- Never delete or recreate `.meta` files. Keep asset GUIDs intact; move or rename assets through Unity, not the file system.
- Never edit `Library/`, `Temp/`, `Obj/`, `Logs/` or generated `.csproj`/`.sln` files.
- "Unused" checks also grep scenes and prefabs for serialized fields and UnityEvent method names.
- After changes: check the Console for compile errors, and run the relevant EditMode/PlayMode tests if the project has them.
- Save screenshots, profiler captures and snapshots outside `Assets/` (in `_claude/<task>/`), or return them inline. Never put `_claude/` inside `Assets/` (Unity would import it and create `.meta` files).
- MCP tools that call external services or change the project setup need approval for that specific call: `generate_image/model/audio`, Sketchfab import, `blender_bridge`, package add/remove, `deploy_package`, lightmap bakes.
- Temporarily toggling objects or renderers (previews, screenshots, tests)? Record each one's prior state and restore exactly that, never a blanket reset. Never reload a dirty scene to undo; it can discard the user's unsaved edits.

