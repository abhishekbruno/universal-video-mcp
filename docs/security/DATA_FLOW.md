# Data flow

1. The local operator selects a client and controls the file containing exact editing and project grants. The client can receive registration details locally, including the gateway executable path. Only named, local path overrides are included in registration.
2. The gateway receives a tool call over STDIO. Approved arguments and a project identity check are sent to the corresponding locally started backend. A project identity probe stays inside the bridge. Calls targeting an unmatched project stop before dispatch.
3. Private backends exchange tool results over STDIO. Gateway public results are generated status summaries. The public catalog exposes the gateway's reviewed inspection schemas or a generic approved input object. The pinned backend's original input schema is used internally.
4. Adobe's CEP bridge uses its local exchange files. Resolve uses the native scripting interface. Native applications and backend-created local files are outside response sanitization. Local permission checks and prevention of unsafe editor-state races need native validation.
5. The AI client receives the status summary and independently controls interaction with its provider. Bridge rules cannot retroactively remove project details included in a user's prompt or its tool arguments.
