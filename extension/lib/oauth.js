function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function pkcePair() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return { verifier, challenge: base64url(digest) };
}

/**
 * Signs in to OpenRouter with the user's own account (OAuth PKCE) and returns an API key scoped to this browser.
 * The key is stored locally; nothing passes through any Prism server.
 */
export async function signInOpenRouter() {
  const { verifier, challenge } = await pkcePair();
  const redirect = browser.identity.getRedirectURL();
  const authUrl =
    `https://openrouter.ai/auth?callback_url=${encodeURIComponent(redirect)}` +
    `&code_challenge=${challenge}&code_challenge_method=S256`;
  const result = await browser.identity.launchWebAuthFlow({ url: authUrl, interactive: true });
  const code = new URL(result).searchParams.get("code");
  if (!code) throw new Error("OpenRouter sign-in was cancelled.");
  const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  });
  if (!res.ok) throw new Error(`OpenRouter sign-in failed (${res.status}).`);
  const { key } = await res.json();
  if (!key) throw new Error("OpenRouter didn't return a key.");
  return key;
}
