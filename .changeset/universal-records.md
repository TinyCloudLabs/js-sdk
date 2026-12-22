---
"@tinycloud/operations": minor
"@tinycloud/mcp": minor
---

Use the same personal-record tools for every topic. `healthlog` and `recipes` are ordinary app names, not aliases for installed apps. To find an older record, use `tinycloud_apps_context` with `includeLegacy: true`. Record reads no longer ask for write access.

For installed apps, use knowledge discovery, schema inspection and separately approved SQL reads or changes instead of the removed catalog maps (`TC_APPS_CATALOG_APPS`, `TC_APPS_CATALOG_PERMISSIONS` and the `catalog` permission kind). Directory connectors restrict SQL to named app databases with a discoverable index in the applications space. Existing records stay where they are.

Details: TC-2416
