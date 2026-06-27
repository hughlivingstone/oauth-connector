# @oauth-vault/sdk-node

Small Node client for the OAuth Vault tenant API-key model.

Microsoft is the first built-in provider, but provider keys are treated as
strings so additional providers can be added without changing the tenant route
shape.

```ts
import { OAuthVaultClient } from "@oauth-vault/sdk-node";

const vault = new OAuthVaultClient({
  baseUrl: "https://oauth.example.com",
  apiKey: process.env.OAUTH_VAULT_API_KEY
});

const { authorizationUrl } = await vault.authorizeConnection({
  providerKey: "microsoft",
  userId: "user-123",
  redirectAfter: "https://app.example.com/oauth/complete"
});

const { connections } = await vault.listConnections({
  userId: "user-123",
  providerKey: "microsoft"
});

const token = await vault.issueToken(connections[0].id, {
  requiredScopes: ["https://graph.microsoft.com/Mail.Send"]
});

await vault.proxy(connections[0].id, {
  method: "POST",
  url: "https://graph.microsoft.com/v1.0/me/sendMail",
  body: {
    message: {
      subject: "Hello",
      body: {
        contentType: "Text",
        content: "Sent through OAuth Vault"
      },
      toRecipients: []
    }
  }
});
```

The client covers the currently exposed tenant routes: tenant creation,
connection authorization, connection list/get/delete, token issuance, and proxy
requests. There is no standalone refresh endpoint in the current API; token
refresh happens server-side when issuing a token or proxying a request.
