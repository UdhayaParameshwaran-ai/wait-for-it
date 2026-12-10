import * as oidc from "openid-client";

export type OidcChecks = { state: string; nonce: string; codeVerifier: string };

export type GoogleProfile = { subject: string; email?: string; emailVerified: boolean };

/** The two steps of signing in with Google. Tests use a fake; production uses openidGoogle. */
export type GoogleSignIn = {
  start(): Promise<{ url: string; checks: OidcChecks }>;
  finish(callbackUrl: URL, checks: OidcChecks): Promise<GoogleProfile>;
};

/** Google through OpenID Connect, with PKCE, state and nonce checks. */
export function openidGoogle(options: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): GoogleSignIn {
  let configuration: Promise<oidc.Configuration> | undefined;
  const config = () => {
    configuration ??= oidc
      .discovery(new URL("https://accounts.google.com"), options.clientId, options.clientSecret)
      .catch((error: unknown) => {
        configuration = undefined; // try discovery again next time
        throw error;
      });
    return configuration;
  };

  return {
    async start() {
      const checks: OidcChecks = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        codeVerifier: oidc.randomPKCECodeVerifier(),
      };
      const url = oidc.buildAuthorizationUrl(await config(), {
        redirect_uri: options.redirectUri,
        scope: "openid email",
        state: checks.state,
        nonce: checks.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(checks.codeVerifier),
        code_challenge_method: "S256",
      });
      return { url: url.href, checks };
    },

    async finish(callbackUrl, checks) {
      const tokens = await oidc.authorizationCodeGrant(await config(), callbackUrl, {
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        pkceCodeVerifier: checks.codeVerifier,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims) throw new Error("Google returned no ID token");
      return {
        subject: claims.sub,
        email: typeof claims["email"] === "string" ? claims["email"] : undefined,
        emailVerified: claims["email_verified"] === true,
      };
    },
  };
}
