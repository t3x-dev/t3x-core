# Webhooks

A webhook tells another tool when something happens in a repository. Add one in
**Settings > Webhooks**. T3X sends one event today, `merge.completed`, after a pull request
is merged.

```json
{
  "type": "merge.completed",
  "timestamp": "2027-01-01T00:00:00.000Z",
  "data": { "project_id": "proj_1", "branch": "main", "commit_hash": "sha256:…" }
}
```

## Check each message

T3X follows [Standard Webhooks](https://www.standardwebhooks.com), so its libraries can check a
message for you. Every request has three headers:

| Header | Meaning |
| --- | --- |
| `webhook-id` | The ID of this message. Ignore an ID that you have already handled. |
| `webhook-timestamp` | When it was sent, in seconds. Refuse one that is more than five minutes old. |
| `webhook-signature` | `v1,` and the HMAC-SHA256 of `id.timestamp.body` in base64. |

The key is the part of the secret after `whsec_`, decoded from base64. Use the body exactly as it
arrived, and compare the signatures in constant time.

T3X shows the secret once, when you create the webhook. **New secret** replaces it, and the old one
stops at once.

## Rules

- The address must be public and start with `https://`. T3X does not follow redirects.
- Answer within 10 seconds with a 2xx status. T3X does not send a message again.
- T3X stores the secret encrypted, so a server of your own needs
  [`T3X_CREDENTIAL_ENCRYPTION_KEY`](deployment.md).
