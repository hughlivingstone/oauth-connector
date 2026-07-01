# @oauth-vault/sdk-node

Small Node client for the OAuth Vault tenant API-key model.

Built-in integration keys include `google-gmail`, `google-calendar`,
`google-drive`, `microsoft-outlook`, `microsoft-calendar`,
`microsoft-onedrive`, `github`, `slack`, `notion`, and `linear`. Provider keys remain
response metadata for grouping integrations by provider family.

```ts
import { OAuthVaultClient } from "@oauth-vault/sdk-node";

const vault = new OAuthVaultClient({
  baseUrl: "https://oauth.example.com",
  apiKey: process.env.OAUTH_VAULT_API_KEY
});

const { authorizationUrl } = await vault.authorizeConnection({
  integrationKey: "google-gmail",
  userId: "user-123",
  redirectAfter: "https://app.example.com/oauth/complete"
});

// redirectAfter is browser UX only. Backend completion should be driven by the
// signed OAuth completion webhook, then verified by fetching the connection.
const { connections } = await vault.listConnections({
  userId: "user-123",
  integrationKey: "google-gmail"
});

const token = await vault.issueToken(connections[0].id, {
  requiredScopes: ["https://www.googleapis.com/auth/gmail.send"]
});

await vault.proxy(connections[0].id, {
  method: "POST",
  url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
  body: {
    raw: "base64url-encoded-rfc-2822-message"
  }
});

await vault.authorizeConnection({
  integrationKey: "slack",
  userId: "user-123"
});

await vault.proxy("slack-connection-id", {
  method: "POST",
  url: "https://slack.com/api/chat.postMessage",
  body: {
    channel: "C0123456789",
    text: "Sent through OAuth Vault"
  }
});
```

The client covers the currently exposed tenant routes: tenant creation,
connection authorization, connection list/get/delete, token issuance, and proxy
requests. There is no standalone refresh endpoint in the current API; token
refresh happens server-side when issuing a token or proxying a request.

OAuth completion webhooks are configured through the admin API, not this tenant
API-key client. Webhook receivers should verify `X-OAuth-Vault-Signature`,
dedupe `X-OAuth-Vault-Event-Id`, and fetch the connection before updating local
state.
