# MCP operations

MCP is opt-in. Read tools are available through individual scopes; the only write operation currently available is a narrowly scoped, single-item addition to the configured shopping list. It is disabled unless `MCP_ENABLED=true` (standalone) or `mcp_enabled: true` (add-on options). Enabling it does not create credentials or grant Home Assistant access to a client.

## Create and revoke a client credential

Use the existing Family Hub administrator session or authenticated Home Assistant Ingress. Mutating requests must include `X-FH: 1`.

Create a credential (the raw token is returned once only):

```http
POST /api/admin/mcp/credentials
Content-Type: application/json
X-FH: 1

{
  "name": "ChatGPT",
  "scopes": ["agenda:read", "lists:read", "dashboard:read", "home:read", "devices:read"]
}
```

The optional `expires_at` field is an ISO-8601 timestamp. If omitted, credentials expire after 90 days; the maximum lifetime is 365 days, and no more than 50 active credentials can exist at once. Store the returned `token` in the AI client's secret field. It cannot be retrieved again.

- `GET /api/admin/mcp/credentials` lists names, scopes, creation/expiry, revocation and last-use metadata. It never returns token material.
- `DELETE /api/admin/mcp/credentials/{id}` revokes one credential immediately.
- Each AI client should have its own credential. Do not share tokens between clients.
- Restoring a Family Hub backup revokes all MCP credentials.

## Connect

The Streamable HTTP endpoint is `/mcp`. Send the credential as `Authorization: Bearer fh_mcp_...`. Every HTTP request is authenticated independently; the transport is stateless and has no long-lived MCP session.

Direct clients must use HTTPS. HA Ingress is accepted as a trusted local TLS-terminating hop, but still requires the MCP bearer token. A reverse proxy must be explicitly trusted through `TRUST_PROXY` / `trusted_proxies`; forwarded headers from any other peer are ignored. When an `Origin` header is present, it must match the request host and effective HTTPS scheme. No CORS access is enabled.

## Tools

- `get_family_agenda`: next 14 days; title and times only.
- `get_todo_overview` (`lists:read`): list counts only. No item text, due dates or UIDs.
- `add_shopping_item` (`lists:write`): adds one validated item (1–120 characters) to the administrator-selected shopping list, with a 10-write-per-minute per-token limit and a 200-item list cap. It returns only `{ added: true, list: "shopping" }`; it cannot read, edit, delete, choose another list or perform bulk operations. The item text is not included in audit records.
- `get_dashboard_structure`: layout summary, counts and broad categories only.
- `get_device_states`: normalized state of administrator-approved bindings in the configured allowlist. Media players expose playback state only. Temperature/humidity sensors expose current value and unit without room labels.
- `get_system_health`: coarse Family Hub and Home Assistant connection status.

No tool exposes raw HA entity IDs, raw attributes, recorder/history, cameras, security devices, presence, arbitrary HA services, existing To-do item text, calendar descriptions/locations/attendees, or media content. The only write operation in this phase is the single-item shopping-list addition above; calendar writes, edits, completion, deletion, bulk operations and device control remain unavailable.

## Configuration

- `MCP_ENABLED`: false unless explicitly enabled.
- `MCP_DASHBOARD_ALLOWED_DOMAINS`: defaults to `light,switch,climate,vacuum,media_player`. Only these supported, non-sensitive categories can be added to the read projection. Temperature and humidity sensors are separately restricted by device class and supported unit.
- `MCP_DEVICE_CONTROL_ALLOWED_DOMAINS`: empty by default. This implementation has no device-control tool; configuring this list does not enable control.

The endpoint enforces a 64 KiB request-body cap and 60 requests per credential per minute. MCP requests do not inherit kiosk pairing or admin sessions. Tool calls write a bounded audit record (last 5,000 calls): credential ID, tool name, scope, timestamp and success/error only. Arguments, results, entity IDs and household text are never written to the audit table.
